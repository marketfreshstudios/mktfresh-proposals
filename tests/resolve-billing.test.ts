import { expect, it } from "vitest";
import { setup, staff, clientActor, signature } from "./helpers";
import { proposalAction } from "../src/lib/proposal-actions";
import {
  billingIssues,
  billingResolved,
  inView,
} from "../src/lib/proposal-state";

// Owner 15 Dec: billing handled outside Yeswell can be resolved so it stops
// showing as a problem, until something about billing changes again.
it("resolving a billing problem clears it until billing changes", async () => {
  const { repo, service, draft } = await setup();
  const sent = await service.send(draft.id, staff);
  const signed = await service.sign(
    sent.id,
    signature(sent.revision),
    "client",
    clientActor,
    { token: sent.token!, password: "" },
  );
  signed.billing_links = [
    {
      provider: "stripe",
      status: "failed",
      attempts: 1,
      last_error: "Card declined",
    },
  ];
  await repo.save(signed, signed.revision);
  const failing = (await repo.get(signed.id))!;
  expect(billingIssues(failing)).toBe(true);
  expect(billingResolved(failing)).toBe(false);
  expect(inView(failing, "billing-issues")).toBe(true);

  const resolved = await proposalAction(
    repo,
    failing.id,
    failing.revision,
    "resolve_billing",
    staff,
  );
  expect(resolved.billing_resolved).toMatchObject({ by: staff.actor });
  expect(resolved.events.at(-1)?.type).toBe("billing_resolved");
  expect(billingResolved(resolved)).toBe(true);
  expect(inView(resolved, "billing-issues")).toBe(false);

  // A new failure (another attempt) brings it back.
  resolved.billing_links[0].attempts = 2;
  expect(billingResolved(resolved)).toBe(false);

  const clean = { ...resolved, billing_links: [] };
  await repo.save(clean, resolved.revision);
  const fresh = (await repo.get(clean.id))!;
  await expect(
    proposalAction(repo, fresh.id, fresh.revision, "resolve_billing", staff),
  ).rejects.toThrow("There is no billing problem to resolve");
});

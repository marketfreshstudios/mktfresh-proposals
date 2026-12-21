import { afterEach, expect, it, vi } from "vitest";
import { setup, staff, clientActor, signature } from "./helpers";
import { publicResult } from "../src/lib/service";
import { publishedExpiry } from "../src/lib/editor-publication";
import { eventLabel } from "../src/lib/event-label";
import { mutate } from "../src/lib/repository";

const start = "2026-03-06T14:00:00.000Z";
afterEach(() => vi.useRealTimers());

async function fixture() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(start));
  const f = await setup();
  f.service.clock = () => new Date();
  return f;
}

it("changes a sent link's expiry right away without publishing work in progress", async () => {
  const f = await fixture();
  const sent = await f.service.send(f.draft.id, staff);
  // Unpublished work in progress stays unpublished.
  await mutate(f.repo, sent.id, (p) => {
    p.title = "Work in progress title";
  });
  const before = (await f.repo.get(sent.id))!;
  const versions = before.versions.length;
  const changed = await f.service.setExpiry(
    sent.id,
    before.revision,
    "2026-04-30T23:59:59.000Z",
    staff,
  );
  expect(publishedExpiry(changed)).toBe("2026-04-30T23:59:59.000Z");
  expect(changed.valid_until).toBe("2026-04-30T23:59:59.000Z");
  expect(changed.versions).toHaveLength(versions + 1);
  const latest = changed.versions.at(-1)!;
  expect(latest.variables_resolved["proposal.valid_until"]).toMatch(
    /April 30, 2026/,
  );
  expect(latest.content).toEqual(before.versions.at(-1)!.content);
  const client = publicResult(changed);
  expect(client.title).not.toBe("Work in progress title");
  expect(client.valid_until).toBe("2026-04-30T23:59:59.000Z");
  const e = changed.events.at(-1)!;
  expect(e.type).toBe("expiry_changed");
  expect(eventLabel(e)).toBe("Expiry date changed");
});

it("removes the expiry and reopens an expired link without starting a new reminder cycle", async () => {
  const f = await fixture();
  const sent = await f.service.send(f.draft.id, staff);
  await f.service.setExpiry(
    sent.id,
    (await f.repo.get(sent.id))!.revision,
    "2026-03-08T00:00:00.000Z",
    staff,
  );
  vi.setSystemTime(new Date("2026-03-09T00:00:00.000Z"));
  await f.service.tick();
  const expired = (await f.repo.get(sent.id))!;
  expect(expired.status).toBe("expired");
  const reopened = await f.service.setExpiry(
    sent.id,
    expired.revision,
    null,
    staff,
  );
  expect(reopened.status).toBe("sent");
  expect(publishedExpiry(reopened)).toBeNull();
  const e = reopened.events.at(-1)!;
  expect(eventLabel(e)).toBe("Expiry date removed | link reopened");
  expect(reopened.events.filter((x) => x.type === "reopened")).toHaveLength(0);
  // The client can sign again.
  const signed = await f.service.sign(
    sent.id,
    signature(reopened.revision),
    "client",
    clientActor,
    { token: reopened.token!, password: "" },
  );
  expect(signed.status).toBe("signed_by_client");
});

it("refuses past dates, stale revisions, clients and signed proposals", async () => {
  const f = await fixture();
  const sent = await f.service.send(f.draft.id, staff);
  const rev = (await f.repo.get(sent.id))!.revision;
  await expect(
    f.service.setExpiry(sent.id, rev, "2026-03-01T00:00:00.000Z", staff),
  ).rejects.toThrow("Choose a date in the future");
  await expect(
    f.service.setExpiry(sent.id, rev - 1, null, staff),
  ).rejects.toThrow(/Proposal changed/);
  await expect(
    f.service.setExpiry(sent.id, rev, null, clientActor),
  ).rejects.toThrow(/Staff authorization/);
  const signed = await f.service.sign(
    sent.id,
    signature(rev),
    "client",
    clientActor,
    { token: sent.token!, password: "" },
  );
  await expect(
    f.service.setExpiry(sent.id, signed.revision, null, staff),
  ).rejects.toThrow(/unsigned proposals/);
});

it("sets a draft's expiry without creating a version", async () => {
  const f = await fixture();
  const d = (await f.repo.get(f.draft.id))!;
  const changed = await f.service.setExpiry(
    d.id,
    d.revision,
    "2026-05-01T03:59:59.000Z",
    staff,
  );
  expect(changed.valid_until).toBe("2026-05-01T03:59:59.000Z");
  expect(changed.versions).toHaveLength(0);
});

import { expect, it } from "vitest";
import { setup, staff } from "./helpers";
import { Worker, MockMailer } from "../src/lib/jobs";
import { MockBillingProvider } from "../src/lib/billing";
import { sha256 } from "../src/lib/content";
import { proposalEmailLog } from "../src/lib/email-templates";
import { sendCc } from "../src/lib/service";

function worker(repo: ConstructorParameters<typeof Worker>[0]) {
  const mailer = new MockMailer(),
    bytes = Buffer.from("mock PDF");
  return {
    mailer,
    worker: new Worker(
      repo,
      { put: async () => {}, get: async () => bytes },
      mailer,
      {
        qbo: new MockBillingProvider("qbo"),
        stripe: new MockBillingProvider("stripe"),
      },
      async () => ({ body: bytes, pdf: bytes, bodyHash: sha256(bytes) }),
    ),
  };
}

it("copies the proposal email to CC addresses, skipping the client and duplicates, and logs them", async () => {
  const { repo, service, draft } = await setup();
  const p = await service.send(draft.id, staff, false, undefined, {
    cc: [" ops@acme.test ", "OPS@acme.test", draft.client.email, ""],
  });
  const job = p.jobs.find((j) => j.id.includes(":send:"))!;
  expect(job.payload.cc).toEqual(["ops@acme.test"]);
  expect(p.events.findLast((e) => e.type === "sent")!.metadata.cc).toEqual([
    "ops@acme.test",
  ]);
  const { mailer, worker: w } = worker(repo);
  await w.drain(p.id);
  const sent = [...mailer.sent.values()] as Array<{
    to: string;
    cc?: string[];
  }>;
  const client = sent.find((e) => e.to === p.client.email)!;
  expect(client.cc).toEqual(["ops@acme.test"]);
  const log = await proposalEmailLog(repo, p.id);
  expect(
    log.find((l) => l.snapshot.to === p.client.email)!.snapshot.cc,
  ).toEqual(["ops@acme.test"]);
  // Staff notifications never carry the client's CC list.
  expect(sent.filter((e) => e.to !== p.client.email && e.cc)).toHaveLength(0);
});

it("sends without CC by default and rejects bad or too many addresses", async () => {
  const { service, draft } = await setup();
  const p = await service.send(draft.id, staff);
  expect(p.jobs.find((j) => j.id.includes(":send:"))!.payload.cc).toBe(
    undefined,
  );
  expect(() => sendCc(["not-an-email"])).toThrow(
    "not-an-email isn't a valid email address",
  );
  expect(() =>
    sendCc([
      "a@x.test",
      "b@x.test",
      "c@x.test",
      "d@x.test",
      "e@x.test",
      "f@x.test",
    ]),
  ).toThrow("Add up to 5 CC addresses");
});

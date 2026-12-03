import { expect, it } from "vitest";
import { setup, staff } from "./helpers";
import type { StripeTransport } from "../src/lib/catalog";
import type { Client } from "../src/lib/model";
import { syncStripeClients } from "../src/lib/stripe-client-sync";
import { saveClient } from "../src/lib/clients";

const item = (
  id: string,
  product: string,
  amount: number,
  lookup?: string,
) => ({
  id,
  quantity: 1,
  price: {
    unit_amount: amount,
    currency: "usd",
    lookup_key: lookup ?? null,
    nickname: null,
    product,
    recurring: { interval: "month", interval_count: 1 },
  },
});
const sub = (
  id: string,
  customer: { id: string; email: string | null; name: string | null },
  status: string,
  items: ReturnType<typeof item>[],
) => ({
  id,
  status,
  livemode: false,
  customer,
  items: { data: items, has_more: false },
});

function fakeStripe(subscriptions: unknown[]): StripeTransport {
  return {
    livemode: false,
    async get<T>(path: string) {
      if (path === "/v1/subscriptions")
        return { data: subscriptions, has_more: false } as T;
      if (path === "/v1/products")
        return {
          data: [
            { id: "prod_host", name: "Hosting" },
            { id: "prod_care", name: "Care Standard" },
          ],
          has_more: false,
        } as T;
      throw new Error("unexpected " + path);
    },
    async post() {
      throw new Error("the sync never writes to Stripe");
    },
  } as unknown as StripeTransport;
}

it("imports current subscribers, links exact email matches and lists unclear ones", async () => {
  const { repo, draft } = await setup();
  const existing = draft.client as Client;
  await saveClient(repo, {
    ...existing,
    id: "00000000-0000-4000-8000-0000000000c2",
    company: "Cedar Studio",
    email: "hello@cedar.test",
  });
  const api = fakeStripe([
    // New customer: becomes a client with two plans across two subscriptions.
    sub(
      "sub_1",
      { id: "cus_new", email: "Owner@Birch.test", name: "Birch Co" },
      "active",
      [item("si_1", "prod_host", 2500)],
    ),
    sub(
      "sub_2",
      { id: "cus_new", email: "Owner@Birch.test", name: "Birch Co" },
      "past_due",
      [item("si_2", "prod_care", 8500)],
    ),
    // Exact email match: links to the existing client.
    sub(
      "sub_3",
      { id: "cus_match", email: existing.email, name: "Anything" },
      "trialing",
      [item("si_3", "prod_host", 2500)],
    ),
    // Same name, different email: review, not a duplicate client.
    sub(
      "sub_4",
      {
        id: "cus_name",
        email: "billing@cedar-other.test",
        name: "Cedar Studio",
      },
      "active",
      [item("si_4", "prod_host", 2500)],
    ),
    // No email: review.
    sub(
      "sub_5",
      { id: "cus_noemail", email: null, name: "Mystery" },
      "unpaid",
      [item("si_5", "prod_host", 2500)],
    ),
    // Canceled: ignored.
    sub(
      "sub_6",
      { id: "cus_gone", email: "gone@x.test", name: "Gone" },
      "canceled",
      [item("si_6", "prod_host", 2500)],
    ),
  ]);
  const result = await syncStripeClients(repo, api, {
    ...staff,
    workspace_id: repo.workspaceId,
  } as never);
  expect(result).toMatchObject({ created: 1, linked: 1, updated: 0 });
  expect(result.review.map((r) => [r.customer_id, r.reason])).toEqual([
    ["cus_name", "A client named Cedar Studio has a different email"],
    ["cus_noemail", "No email in Stripe"],
  ]);
  const clients = await repo.entities<Client>("clients");
  const birch = clients.find((c) => c.stripe_customer_id === "cus_new")!;
  expect(birch).toMatchObject({
    company: "Birch Co",
    email: "owner@birch.test",
  });
  expect(birch.stripe_plans!.map((p) => [p.name, p.amount, p.status])).toEqual([
    ["Hosting", 2500, "active"],
    ["Care Standard", 8500, "past_due"],
  ]);
  expect(clients.find((c) => c.id === existing.id)!.stripe_customer_id).toBe(
    "cus_match",
  );
  expect(clients.some((c) => c.email === "gone@x.test")).toBe(false);

  // The hourly run only refreshes linked clients: it never adds or links.
  const before = (await repo.entities<Client>("clients")).length;
  const hourly = await syncStripeClients(
    repo,
    fakeStripe([
      sub(
        "sub_7",
        { id: "cus_later", email: "new@later.test", name: "Later Co" },
        "active",
        [item("si_7", "prod_host", 2500)],
      ),
    ]),
    undefined,
    "plans",
  );
  expect(hourly).toMatchObject({ created: 0, linked: 0, review: [] });
  expect((await repo.entities<Client>("clients")).length).toBe(before);
  // Restore the plans that run cleared (no current subscriptions in that fake).
  await syncStripeClients(repo, api, undefined, "plans");

  // A client edit keeps the plans; a second run changes nothing.
  await saveClient(repo, { ...birch, notes: "Edited", stripe_plans: [] });
  const edited = (await repo.entities<Client>("clients")).find(
    (c) => c.id === birch.id,
  )!;
  expect(edited.notes).toBe("Edited");
  expect(edited.stripe_plans).toHaveLength(2);
  const again = await syncStripeClients(repo, api);
  expect(again).toMatchObject({ created: 0, linked: 0, updated: 0 });

  // When the subscriptions end, the client stays linked with no plans.
  const ended = await syncStripeClients(repo, fakeStripe([]));
  expect(ended.updated).toBe(2);
  const after = (await repo.entities<Client>("clients")).find(
    (c) => c.id === birch.id,
  )!;
  expect(after.stripe_customer_id).toBe("cus_new");
  expect(after.stripe_plans).toEqual([]);
});

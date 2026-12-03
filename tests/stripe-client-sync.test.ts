import { expect, it } from "vitest";
import { setup, staff } from "./helpers";
import type { StripeTransport } from "../src/lib/catalog";
import type { Client } from "../src/lib/model";
import {
  stripeContactName,
  syncStripeClients,
} from "../src/lib/stripe-client-sync";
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

it("reads the contact person from Stripe's fields in MarketFresh's formats", () => {
  const name = (fields: Record<string, unknown>) =>
    stripeContactName({ id: "cus_1", email: null, name: null, ...fields });
  expect(name({ individual_name: "Ava Stone" })).toEqual({
    first_name: "Ava",
    last_name: "Stone",
  });
  expect(
    name({ metadata: { contact_name: "Pine Labs — Noah  Reed" } }),
  ).toEqual({
    first_name: "Noah",
    last_name: "Reed",
  });
  expect(name({ description: "Contact: Margaret (Meg) van Dyke" })).toEqual({
    first_name: "Margaret",
    last_name: "van Dyke",
  });
  expect(name({ description: "Name: Leo Park, Guest" })).toEqual({
    first_name: "Leo",
    last_name: "Park",
  });
  expect(name({ description: "pinelabs.example" })).toBeNull();
  expect(name({ metadata: { contact: "someone@example.test" } })).toBeNull();
});

it("fills blank contact details on Import, keeps entered ones, and stays out of the hourly run", async () => {
  const { repo } = await setup();
  const blank = await saveClient(repo, {
    id: "00000000-0000-4000-8000-0000000000d1",
    company: "Pine Labs",
    first_name: "",
    last_name: "",
    email: "hello@pine.test",
    phone: "",
    notes: "",
    qbo_customer_id: null,
    stripe_customer_id: null,
  });
  const named = await saveClient(repo, {
    ...blank,
    id: "00000000-0000-4000-8000-0000000000d2",
    company: "Oak Partners",
    first_name: "Kept",
    last_name: "Name",
    email: "hi@oak.test",
  });
  const customer = (
    id: string,
    email: string,
    extra: Record<string, unknown>,
  ) => ({ id, email, name: null, ...extra });
  const api = fakeStripe([
    sub(
      "sub_p",
      customer("cus_pine", blank.email, {
        name: "Pine Labs",
        business_name: "Pine Labs LLC",
        metadata: { contact_name: "Noah Reed" },
        address: {
          line1: "1 Main St",
          line2: null,
          city: "Clover",
          state: "SC",
          postal_code: "29710",
          country: "US",
        },
      }) as never,
      "active",
      [item("si_p", "prod_host", 2500)],
    ),
    sub(
      "sub_o",
      customer("cus_oak", named.email, {
        individual_name: "Other Person",
      }) as never,
      "active",
      [item("si_o", "prod_host", 2500)],
    ),
    sub(
      "sub_n",
      customer("cus_new", "new@birch.test", {
        name: "Birch",
        business_name: "Birch Co",
        description: "Contact: Birch Co — Ava Stone",
      }) as never,
      "active",
      [item("si_n", "prod_host", 2500)],
    ),
  ]);
  await syncStripeClients(repo, api);
  const clients = await repo.entities<Client>("clients");
  const pine = clients.find((c) => c.id === blank.id)!;
  expect(pine).toMatchObject({
    first_name: "Noah",
    last_name: "Reed",
    company: "Pine Labs",
    address: { line1: "1 Main St", city: "Clover", region: "SC" },
  });
  expect(clients.find((c) => c.id === named.id)).toMatchObject({
    first_name: "Kept",
    last_name: "Name",
  });
  expect(clients.find((c) => c.email === "new@birch.test")).toMatchObject({
    company: "Birch Co",
    first_name: "Ava",
    last_name: "Stone",
  });

  // Already linked but blank: Import fills it; the hourly run never does.
  await saveClient(repo, { ...pine, first_name: "", last_name: "" });
  await syncStripeClients(repo, api, undefined, "plans");
  expect(
    (await repo.entities<Client>("clients")).find((c) => c.id === blank.id),
  ).toMatchObject({ first_name: "", last_name: "" });
  const again = await syncStripeClients(repo, api);
  expect(again.details).toBe(1);
  expect(
    (await repo.entities<Client>("clients")).find((c) => c.id === blank.id),
  ).toMatchObject({ first_name: "Noah", last_name: "Reed" });
});

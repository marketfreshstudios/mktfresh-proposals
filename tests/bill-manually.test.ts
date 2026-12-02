import { expect, it } from "vitest";
import {
  cloneQuote,
  billingLines,
  quoteSublines,
} from "../src/lib/quote-model";
import { bill, MockBillingProvider } from "../src/lib/billing";
import { billingDisplay } from "../src/lib/billing-display";
import { mutate } from "../src/lib/repository";
import { StripeProvider } from "../src/lib/providers/stripe";
import type { StripeTransport } from "../src/lib/catalog";
import { BillingLineSchema } from "../src/lib/model";
import { setup, staff, clientActor, signature } from "./helpers";

it("lines marked Bill manually stay out of Stripe billing and checkout", async () => {
  const { repo, service, draft } = await setup();
  const recurring = draft.quote.findIndex((i) =>
    i.sublines.some((s) => s.interval !== "one_time"),
  );
  await mutate(repo, draft.id, (p) => {
    const items = cloneQuote(p.quote);
    items[recurring].bill_manually = true;
    p.quote = items;
  });
  let p = await service.send(draft.id, staff);
  p = await service.sign(p.id, signature(p.revision), "client", clientActor, {
    token: p.token!,
    password: "",
  });
  const manual = billingLines(p.versions.at(-1)!.quote).filter(
    (l) => l.bill_manually,
  );
  expect(manual.length).toBeGreaterThan(0);
  const stripe = new MockBillingProvider("stripe");
  const link = await bill(p, "stripe", stripe);
  const billed = (link.metadata?.lines ?? []) as { id: string }[];
  expect(billed.some((l) => manual.some((m) => m.id === l.id))).toBe(false);
  expect(link.metadata?.manual_line_ids).toEqual(manual.map((l) => l.id));
  const display = billingDisplay(p.versions.at(-1)!.quote, [], true);
  expect(
    display.checkout[0].lines.some((l) => manual.some((m) => m.id === l.id)),
  ).toBe(false);
});

it("a custom recurring line with no category bills under Custom Services, made once in Stripe", async () => {
  const { repo, draft } = await setup();
  const calls: { path: string; params: any }[] = [];
  let created = false;
  const api: StripeTransport = {
    async get<T>(path: string, params: Record<string, string>) {
      if (path === "/v1/products")
        return {
          data: created
            ? [
                {
                  id: "prod_default",
                  name: "Custom Services",
                  metadata: {
                    custom_family: "true",
                    workspace_id: repo.workspaceId,
                  },
                },
              ]
            : [],
          has_more: false,
        } as T;
      if (path === "/v1/products/prod_default")
        return {
          id: "prod_default",
          name: "Custom Services",
          active: true,
          metadata: { custom_family: "true" },
        } as T;
      if (path === "/v1/subscriptions")
        return { data: [], has_more: false } as T;
      if (path === "/v1/customers/cus_test")
        return {
          id: "cus_test",
          livemode: false,
          email: draft.client.email,
          name: draft.client.company,
          invoice_settings: { default_payment_method: null },
        } as T;
      throw new Error("Unexpected GET " + path + JSON.stringify(params));
    },
    async post<T>(path: string, params: Record<string, unknown>) {
      calls.push({ path, params });
      if (path === "/v1/products") {
        created = true;
        return { id: "prod_default", name: "Custom Services" } as T;
      }
      return (
        path === "/v1/checkout/sessions"
          ? { id: "cs_test", url: "https://checkout.stripe.com/test" }
          : { id: "object_test" }
      ) as T;
    },
  };
  const line = BillingLineSchema.parse({
    ...quoteSublines(draft.quote)[1],
    pricing_item_id: null,
    custom_family_id: null,
    stripe_lookup_key: null,
    amount: 150000,
    list_amount: null,
  });
  const provider = new StripeProvider(api, repo);
  for (const run of ["one", "two"])
    await provider.createObject(
      {
        id: "cus_test",
        email: draft.client.email,
        company: draft.client.company,
      },
      [line],
      `default-${run}`,
      { currency: "usd", proposal_id: draft.id, proposal_title: draft.title },
    );
  expect(calls.filter((c) => c.path === "/v1/products")).toHaveLength(1);
  expect(calls.find((c) => c.path === "/v1/products")!.params).toMatchObject({
    name: "Custom Services",
    metadata: { custom_family: "true" },
  });
  const session = calls.find((c) => c.path === "/v1/checkout/sessions")!;
  expect(session.params.line_items[0].price_data).toMatchObject({
    product: "prod_default",
    unit_amount: 150000,
  });
});

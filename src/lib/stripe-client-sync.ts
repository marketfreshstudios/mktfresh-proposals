import { randomUUID } from "node:crypto";
import { liveMode, type StripePage, type StripeTransport } from "./catalog";
import { itemDisplayName } from "./catalogue-display";
import { saveClient } from "./clients";
import { countryCode, normalizedPhone } from "./client-contact";
import { getCountries } from "libphonenumber-js/max";
import type { Actor, Client, Item, StripePlan } from "./model";
import { STRIPE_SYNC_ACTOR, type Repository } from "./repository";
import { workspaceEvent } from "./studio";

/** Subscriptions that make someone a current client (owner, 2 Dec). */
export const SYNC_STATUSES = ["active", "trialing", "past_due", "unpaid"];

export const stripeSyncActor: Actor = {
  actor: STRIPE_SYNC_ACTOR,
  ip: "",
  user_agent: "Stripe client sync",
};

export type StripeClientReview = {
  customer_id: string;
  name: string;
  email: string | null;
  reason: string;
};
export type StripeClientSyncResult = {
  created: number;
  linked: number;
  updated: number;
  /** Existing clients given missing contact details from Stripe. */
  details: number;
  review: StripeClientReview[];
  synced_at: string;
};

type Customer = {
  id: string;
  email: string | null;
  name: string | null;
  deleted?: boolean;
  business_name?: string | null;
  individual_name?: string | null;
  description?: string | null;
  phone?: string | null;
  metadata?: Record<string, string>;
  address?: {
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    postal_code?: string | null;
    country?: string | null;
  } | null;
};

const tidy = (value: string) =>
  value
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** The contact person Stripe holds for a customer, in the order MarketFresh's
 * records use: Stripe's individual name, contact metadata, then the
 * description ("Contact: Company — Person", "Name: Person, Guest"). */
export function stripeContactName(customer: Customer) {
  const description = (customer.description ?? "").split("\n")[0];
  const candidates = [
    customer.individual_name,
    customer.metadata?.contact_name,
    customer.metadata?.contact,
    /^Contact:\s*(.+)$/i.exec(description)?.[1],
    /^Name:\s*([^,]+)/i.exec(description)?.[1],
  ];
  for (const raw of candidates) {
    if (!raw?.trim()) continue;
    // "Company — Person": the person follows the last dash.
    const person = tidy(raw.split(/\s+[—–-]\s+/).at(-1) ?? raw);
    if (!person || person.includes("@")) continue;
    const [first, ...rest] = person.split(" ");
    return {
      first_name: first.slice(0, 100),
      last_name: rest.join(" ").slice(0, 100),
    };
  }
  return null;
}
function stripeAddress(customer: Customer) {
  const a = customer.address;
  if (!a || !Object.values(a).some((v) => v?.trim())) return null;
  const country = a.country ? countryCode(a.country) : "US";
  if (!getCountries().includes(country as never)) return null;
  return {
    line1: a.line1?.trim() ?? "",
    line2: a.line2?.trim() ?? "",
    city: a.city?.trim() ?? "",
    region: a.state?.trim() ?? "",
    postal_code: a.postal_code?.trim() ?? "",
    country,
  };
}
function stripePhone(customer: Customer) {
  if (!customer.phone?.trim()) return "";
  try {
    return normalizedPhone(customer.phone.trim());
  } catch {
    return "";
  }
}
const blankAddress = (address: Record<string, string> | undefined) =>
  !address ||
  !["line1", "line2", "city", "region", "postal_code"].some((k) =>
    address[k]?.trim(),
  );
/** Contact details from Stripe for the fields this client leaves blank;
 * never overwrites anything staff entered. Null when nothing would change. */
function fillBlanks(client: Client, customer: Customer): Client | null {
  const next = { ...client };
  const name = stripeContactName(customer);
  if (name && !client.first_name.trim() && !client.last_name.trim())
    Object.assign(next, name);
  const address = stripeAddress(customer);
  if (address && blankAddress(client.address)) next.address = address;
  const phone = stripePhone(customer);
  if (phone && !client.phone?.trim()) next.phone = phone;
  return JSON.stringify(next) === JSON.stringify(client) ? null : next;
}
type SubscriptionItem = {
  id: string;
  quantity?: number;
  price: {
    unit_amount: number | null;
    currency: string;
    lookup_key: string | null;
    nickname: string | null;
    product: string;
    recurring: { interval: string; interval_count: number } | null;
  };
};
type Subscription = {
  id: string;
  status: string;
  livemode: boolean;
  customer: string | Customer;
  items: StripePage<SubscriptionItem>;
};

async function allPages<T extends { id: string }>(
  api: StripeTransport,
  path: string,
  params: Record<string, string>,
) {
  const out: T[] = [];
  let cursor = "";
  for (;;) {
    const page = await api.get<StripePage<T>>(path, {
      ...params,
      limit: "100",
      ...(cursor ? { starting_after: cursor } : {}),
    });
    out.push(...page.data);
    if (!page.has_more || !page.data.length) return out;
    cursor = page.data.at(-1)!.id;
  }
}

/** Current Stripe plans for every customer with a current subscription. */
async function stripeCustomers(api: StripeTransport, catalog: Item[]) {
  const live = liveMode(api);
  const [subscriptions, products] = await Promise.all([
    allPages<Subscription>(api, "/v1/subscriptions", {
      status: "all",
      "expand[]": "data.customer",
    }),
    allPages<{ id: string; name: string }>(api, "/v1/products", {}),
  ]);
  const productName = new Map(products.map((p) => [p.id, p.name]));
  const customers = new Map<
    string,
    { customer: Customer; plans: StripePlan[] }
  >();
  for (const sub of subscriptions) {
    if (sub.livemode !== live || !SYNC_STATUSES.includes(sub.status)) continue;
    const customer =
      typeof sub.customer === "string"
        ? { id: sub.customer, email: null, name: null }
        : sub.customer;
    if (customer.deleted) continue;
    let items = sub.items.data;
    if (sub.items.has_more)
      items = await allPages<SubscriptionItem>(api, "/v1/subscription_items", {
        subscription: sub.id,
      });
    const entry = customers.get(customer.id) ?? { customer, plans: [] };
    for (const item of items) {
      const price = item.price;
      const known = catalog.find(
        (i) =>
          !!price.lookup_key &&
          (i.stripe_lookup_key === price.lookup_key ||
            i.sublines?.some((s) => s.stripe_lookup_key === price.lookup_key)),
      );
      entry.plans.push({
        name: known
          ? itemDisplayName(known)
          : price.nickname ||
            productName.get(price.product) ||
            price.lookup_key ||
            "Subscription",
        amount: (price.unit_amount ?? 0) * (item.quantity ?? 1),
        currency: price.currency.toUpperCase(),
        interval: price.recurring?.interval ?? "month",
        interval_count: price.recurring?.interval_count ?? 1,
        status: sub.status,
      });
    }
    customers.set(customer.id, entry);
  }
  return customers;
}

const same = (a: StripePlan[] | undefined, b: StripePlan[]) =>
  JSON.stringify(a ?? []) === JSON.stringify(b);

/**
 * Brings every Stripe customer with a current subscription into Clients and
 * records which products each one pays for. Exact email matches link to the
 * existing client; anything unclear goes to the review list, nothing is
 * guessed. Clients whose subscriptions ended keep their link with no plans.
 */
export async function syncStripeClients(
  repo: Repository,
  api: StripeTransport,
  actor: Actor = stripeSyncActor,
  /** "plans" only refreshes clients already linked (the hourly run); adding
   * and linking clients happens only when staff click Import (owner, 2 Dec). */
  mode: "import" | "plans" = "import",
): Promise<StripeClientSyncResult> {
  const synced_at = new Date().toISOString();
  const customers = await stripeCustomers(
    api,
    await repo.entities<Item>("pricing_items"),
  );
  let clients = await repo.entities<Client>("clients");
  const result: StripeClientSyncResult = {
    created: 0,
    linked: 0,
    updated: 0,
    details: 0,
    review: [],
    synced_at,
  };
  const emailCount = new Map<string, number>();
  for (const { customer } of customers.values()) {
    const email = customer.email?.trim().toLowerCase();
    if (email) emailCount.set(email, (emailCount.get(email) ?? 0) + 1);
  }
  /** Stores the plans; true when they changed. */
  const writePlans = async (client: Client, plans: StripePlan[]) => {
    if (same(client.stripe_plans, plans) && client.stripe_synced_at)
      return false;
    const { archived_at: _archived, ...stored } = client;
    await repo.saveClientContact({
      ...stored,
      stripe_plans: plans,
      stripe_synced_at: synced_at,
    });
    return !same(client.stripe_plans, plans);
  };
  const review = (customer: Customer, reason: string) =>
    result.review.push({
      customer_id: customer.id,
      name: customer.name || customer.email || customer.id,
      email: customer.email,
      reason,
    });

  for (const { customer, plans } of customers.values()) {
    let linked = clients.find((c) => c.stripe_customer_id === customer.id);
    if (linked) {
      // Clicking Import also fills contact details the client is missing.
      const filled = mode === "import" ? fillBlanks(linked, customer) : null;
      if (filled) {
        linked = await saveClient(repo, filled);
        result.details++;
      }
      if (await writePlans(linked, plans)) result.updated++;
      continue;
    }
    if (mode === "plans") continue;
    const email = customer.email?.trim().toLowerCase();
    if (!email) {
      review(customer, "No email in Stripe");
      continue;
    }
    if ((emailCount.get(email) ?? 0) > 1) {
      review(customer, "Several Stripe customers use this email");
      continue;
    }
    let client = clients.find((c) => c.email.toLowerCase() === email);
    if (client?.stripe_customer_id) {
      review(
        customer,
        "This email's client is linked to another Stripe customer",
      );
      continue;
    }
    if (!client) {
      const name = customer.name?.trim();
      const namesake =
        name &&
        clients.find(
          (c) => c.company.trim().toLowerCase() === name.toLowerCase(),
        );
      if (namesake) {
        review(
          customer,
          `A client named ${namesake.company} has a different email`,
        );
        continue;
      }
      client = await saveClient(repo, {
        id: randomUUID(),
        company: (customer.business_name?.trim() || name || email).slice(
          0,
          200,
        ),
        first_name: "",
        last_name: "",
        ...stripeContactName(customer),
        email,
        phone: stripePhone(customer),
        ...(stripeAddress(customer)
          ? { address: stripeAddress(customer) }
          : {}),
        notes: "",
        qbo_customer_id: null,
        stripe_customer_id: null,
      });
      await workspaceEvent(repo, actor, "client_created", {
        name: client.company,
        client_id: client.id,
        source: "stripe",
      });
      result.created++;
    } else {
      result.linked++;
      const filled = fillBlanks(client, customer);
      if (filled) client = await saveClient(repo, filled);
    }
    await repo.linkClientStripe(
      client.id,
      null,
      client.email,
      customer.id,
      actor,
    );
    client = { ...client, stripe_customer_id: customer.id };
    clients = [...clients.filter((c) => c.id !== client!.id), client];
    await writePlans(client, plans);
  }
  // Linked clients with no current subscription now pay for nothing.
  for (const client of clients)
    if (client.stripe_customer_id && !customers.has(client.stripe_customer_id))
      if (await writePlans(client, [])) result.updated++;
  return result;
}

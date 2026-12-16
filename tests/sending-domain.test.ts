import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DomainTaken,
  applyPlan,
  checkDomain,
  isPlatformDomain,
  removeDomain,
  startDomain,
  type DomainApi,
  type ResendDomain,
} from "../src/lib/sending-domain";
import { LOCAL_WORKSPACE_ID } from "../src/lib/workspace";

const OTHER = "11111111-1111-4111-8111-111111111111";
const records = [
  {
    type: "TXT",
    name: "resend._domainkey",
    value: "p=MIGf",
    status: "not_started",
  },
];

function fakeApi(existing: string[] = ["mktfresh.com", "yeswell.co"]) {
  const domains = new Map<string, ResendDomain>();
  for (const name of existing)
    domains.set(`id-${name}`, {
      id: `id-${name}`,
      name,
      status: "verified",
      records,
    });
  const calls: string[] = [];
  const api: DomainApi = {
    async create(name) {
      calls.push(`create:${name}`);
      if ([...domains.values()].some((d) => d.name === name))
        throw new DomainTaken();
      const d = { id: `id-${name}`, name, status: "not_started", records };
      domains.set(d.id, d);
      return d;
    },
    async get(id) {
      return domains.get(id) ?? null;
    },
    async verify(id) {
      calls.push(`verify:${id}`);
    },
    async remove(id) {
      calls.push(`remove:${id}`);
      domains.delete(id);
    },
  };
  return { api, domains, calls };
}

const saved = process.env.WORKSPACE_DOMAIN;
beforeEach(() => (process.env.WORKSPACE_DOMAIN = "yeswell.co"));
afterEach(() => (process.env.WORKSPACE_DOMAIN = saved));

describe("own sending domain", () => {
  it("never uses a domain until it is verified in the shared account", async () => {
    const { api, domains } = fakeApi();
    const started = await startDomain(
      OTHER,
      { sending_domain: "" },
      { domain: " NorthStar.Studio " },
      api,
    );
    expect(started.sending_domain).toBe("");
    expect(started.sending_domain_setup).toMatchObject({
      domain: "northstar.studio",
      status: "waiting",
      records: [{ type: "TXT", name: "resend._domainkey" }],
    });
    // DNS not there yet: still not used.
    const waiting = await checkDomain(started, api);
    expect(waiting.sending_domain).toBe("");
    domains.get("id-northstar.studio")!.status = "verified";
    const verified = await checkDomain(waiting, api);
    expect(verified.sending_domain).toBe("northstar.studio");
    expect(verified.sending_domain_setup!.status).toBe("verified");
    // Failing later takes it away again.
    domains.get("id-northstar.studio")!.status = "failed";
    expect((await checkDomain(verified, api)).sending_domain).toBe("");
  });

  it("refuses Yeswell's domains and domains already in the account", async () => {
    const { api, calls } = fakeApi();
    for (const domain of ["yeswell.co", "mail.yeswell.co"]) {
      const e = await startDomain(
        OTHER,
        { sending_domain: "" },
        { domain },
        api,
      ).catch((x) => x);
      expect(e.status).toBe(400);
    }
    expect(calls).toEqual([]);
    // Added outside Yeswell or by another workspace.
    const e = await startDomain(
      OTHER,
      { sending_domain: "" },
      { domain: "mktfresh.com" },
      api,
    ).catch((x) => x);
    expect(e.status).toBe(409);
    expect(e.message).toContain("already in use");
    expect(isPlatformDomain("yeswell.co.evil.com")).toBe(false);
  });

  it("a second workspace can't take a domain another workspace added", async () => {
    const { api } = fakeApi([]);
    await startDomain(
      OTHER,
      { sending_domain: "" },
      { domain: "a.studio" },
      api,
    );
    const e = await startDomain(
      "22222222-2222-4222-8222-222222222222",
      { sending_domain: "" },
      { domain: "a.studio" },
      api,
    ).catch((x) => x);
    expect(e.status).toBe(409);
  });

  it("switching domains removes the old one only after the new one is added", async () => {
    const { api, domains, calls } = fakeApi([]);
    const first = await startDomain(
      OTHER,
      { sending_domain: "" },
      { domain: "a.studio" },
      api,
    );
    domains.get("id-a.studio")!.status = "verified";
    const live = await checkDomain(first, api);
    const switched = await startDomain(
      OTHER,
      live,
      { domain: "b.studio" },
      api,
    );
    expect(switched.sending_domain).toBe("");
    expect(switched.sending_domain_setup!.domain).toBe("b.studio");
    expect(calls.indexOf("create:b.studio")).toBeLessThan(
      calls.indexOf("remove:id-a.studio"),
    );
    const removed = await removeDomain(switched, api);
    expect(removed).toEqual({
      sending_domain: "",
      sending_domain_setup: undefined,
    });
    expect(domains.size).toBe(0);
  });

  it("a domain removed from the account outside Yeswell stops being used", async () => {
    const { api, domains } = fakeApi([]);
    const s = await startDomain(
      OTHER,
      { sending_domain: "" },
      { domain: "a.studio" },
      api,
    );
    domains.clear();
    expect(await checkDomain(s, api)).toEqual({
      sending_domain: "",
      sending_domain_setup: undefined,
    });
  });

  it("the platform workspace keeps the domain it had before verification existed", async () => {
    const { api } = fakeApi();
    const e = await startDomain(
      LOCAL_WORKSPACE_ID,
      { sending_domain: "mktfresh.com" },
      { domain: "mktfresh.com" },
      api,
    ).catch((x) => x);
    expect(e.message).toBe("This domain is already set up.");
  });
});

describe("own domain and the plan (owner, 16 Dec)", () => {
  it("trials and unbilled workspaces may use it; a subscription needs the add-on, Agency includes it", async () => {
    const { domainAllowed } = await import("../src/lib/plan-seats");
    const row = (over: object) => ({
      plan_status: "active",
      stripe_subscription_id: "sub_1",
      subscription: null,
      ...over,
    });
    expect(domainAllowed(row({ plan_status: "trial" }))).toBe(true);
    expect(domainAllowed(row({ stripe_subscription_id: null }))).toBe(true);
    expect(
      domainAllowed(row({ subscription: { plan: "studio", domain: false } })),
    ).toBe(false);
    expect(
      domainAllowed(row({ subscription: { plan: "studio", domain: true } })),
    ).toBe(true);
    // subscriptionDetails sets domain for Agency.
    const { subscriptionDetails } = await import("../src/lib/yeswell-billing");
    const agency = subscriptionDetails({
      id: "sub_1",
      customer: "cus_1",
      status: "active",
      cancel_at_period_end: false,
      items: {
        data: [
          {
            price: { lookup_key: "yeswell_agency_monthly", id: "p" },
            quantity: 1,
          },
        ],
      },
    } as any);
    expect(domainAllowed(row({ subscription: agency }))).toBe(true);
  });

  it("a lapsed add-on keeps the setup and falls back to Yeswell; adding it back switches the domain on", async () => {
    const { api, domains } = fakeApi([]);
    const started = await startDomain(
      OTHER,
      { sending_domain: "" },
      { domain: "a.studio" },
      api,
    );
    domains.get("id-a.studio")!.status = "verified";
    const live = await checkDomain(started, api);
    expect(live.sending_domain).toBe("a.studio");
    const lapsed = applyPlan(OTHER, live, false);
    expect(lapsed.sending_domain).toBe("");
    expect(
      "sending_domain_setup" in lapsed && lapsed.sending_domain_setup,
    ).toEqual(live.sending_domain_setup);
    expect(applyPlan(OTHER, lapsed, true).sending_domain).toBe("a.studio");
    // Verified while the plan doesn't cover it: not used.
    expect((await checkDomain(lapsed, api, false)).sending_domain).toBe("");
  });

  it("the platform workspace's legacy domain is unaffected by plans", () => {
    expect(
      applyPlan(LOCAL_WORKSPACE_ID, { sending_domain: "legacy.test" }, false),
    ).toEqual({ sending_domain: "legacy.test" });
  });
});

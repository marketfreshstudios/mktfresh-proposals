import { z } from "zod";
import {
  type DomainRecord,
  type SendingDomainSetup,
} from "./sending-domain-schema";
import { AppError, check } from "./model";
import type { WorkspaceSettings } from "./workspace";
import { LOCAL_WORKSPACE_ID } from "./workspace";

/**
 * A workspace's own email domain (security check 2026-12, finding 1).
 *
 * Every workspace sends through Yeswell's one Resend account, so a domain is
 * only used once this workspace has added it to that account and its DNS
 * records check out. `sending_domain` in settings is the verified domain and
 * nothing else; the request in progress lives in `sending_domain_setup`. Both
 * are written only here, never by the settings form.
 */

export type ResendDomain = {
  id: string;
  name: string;
  status: string;
  records: DomainRecord[];
};

export interface DomainApi {
  /** Adds the domain to the shared account. Throws DomainTaken if it is
   * already there (added by another workspace or outside Yeswell). */
  create(name: string): Promise<ResendDomain>;
  get(id: string): Promise<ResendDomain | null>;
  /** Asks the provider to look at the DNS records again. */
  verify(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export class DomainTaken extends Error {}

export const DomainInputSchema = z
  .object({
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .max(253)
      .regex(
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/,
        "Enter a domain like yourstudio.com",
      ),
  })
  .strict();

const hostOf = (value: string | undefined, email = false) => {
  if (!value) return null;
  try {
    return email
      ? (value.split("@").at(-1)?.toLowerCase() ?? null)
      : new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/** Yeswell's own domains, and every name under them. */
export function platformDomains() {
  return [
    "yeswell.co",
    process.env.WORKSPACE_DOMAIN?.toLowerCase(),
    hostOf(process.env.APP_URL),
    hostOf(process.env.YESWELL_NOTIFICATIONS_EMAIL, true),
  ].filter((d): d is string => !!d);
}
export const isPlatformDomain = (domain: string) =>
  platformDomains().some((p) => domain === p || domain.endsWith(`.${p}`));

const statusOf = (s: string): SendingDomainSetup["status"] =>
  s === "verified" ? "verified" : s === "failed" ? "failed" : "waiting";

function setupFrom(d: ResendDomain): SendingDomainSetup {
  return {
    domain: d.name,
    resend_id: d.id,
    status: statusOf(d.status),
    records: d.records.slice(0, 20).map((r) => ({
      type: r.type,
      name: r.name,
      value: r.value,
      ...(r.priority === undefined ? {} : { priority: r.priority }),
      status: r.status,
    })),
    checked_at: new Date().toISOString(),
  };
}

type Settings = Pick<
  WorkspaceSettings,
  "sending_domain" | "sending_domain_setup"
>;

/**
 * What the settings should hold: the domain only once verified and only while
 * the plan covers it. A lapsed plan keeps the setup, so adding the plan back
 * switches the domain on again without new DNS work.
 */
function apply(
  settings: Settings,
  setup: SendingDomainSetup | undefined,
  allowed: boolean,
) {
  return {
    sending_domain_setup: setup,
    sending_domain: allowed && setup?.status === "verified" ? setup.domain : "",
  };
}

/** Re-applies the plan rule after the plan changes (billing webhook). */
export function applyPlan(
  workspaceId: string,
  settings: Settings,
  allowed: boolean,
) {
  // The platform's own domain predates verification and isn't billed.
  if (legacyDomain(workspaceId, settings))
    return { sending_domain: settings.sending_domain };
  return apply(settings, settings.sending_domain_setup, allowed);
}

/**
 * The domain the platform's own workspace used before verification existed
 * (added to the account directly). Only that workspace keeps it.
 */
const legacyDomain = (workspaceId: string, settings: Settings) =>
  workspaceId === LOCAL_WORKSPACE_ID &&
  !settings.sending_domain_setup &&
  !!settings.sending_domain;

export async function startDomain(
  workspaceId: string,
  settings: Settings,
  raw: unknown,
  api: DomainApi,
  allowed = true,
) {
  const { domain } = DomainInputSchema.parse(raw);
  check(
    !isPlatformDomain(domain),
    "That domain belongs to Yeswell. Enter your own domain.",
    400,
  );
  const current = settings.sending_domain_setup;
  if (current?.domain === domain) return checkDomain(settings, api, allowed);
  check(
    !(
      legacyDomain(workspaceId, settings) && settings.sending_domain === domain
    ),
    "This domain is already set up.",
    409,
  );
  let created: ResendDomain;
  try {
    created = await api.create(domain);
  } catch (e) {
    if (e instanceof DomainTaken)
      throw new AppError(
        409,
        "That domain is already in use. If it's yours, email support@yeswell.co.",
      );
    throw e;
  }
  // Only after the new one is in place: drop the old request.
  if (current) await api.remove(current.resend_id).catch(() => {});
  return apply(settings, setupFrom(created), allowed);
}

export async function checkDomain(
  settings: Settings,
  api: DomainApi,
  allowed = true,
) {
  const setup = settings.sending_domain_setup;
  check(setup, "Add a domain first.", 409);
  await api.verify(setup!.resend_id).catch(() => {});
  const found = await api.get(setup!.resend_id);
  // Removed from the account by someone else: start over.
  if (!found || found.name !== setup!.domain)
    return apply(settings, undefined, allowed);
  return apply(settings, setupFrom(found), allowed);
}

export async function removeDomain(settings: Settings, api: DomainApi) {
  const setup = settings.sending_domain_setup;
  if (setup) await api.remove(setup.resend_id);
  return apply(settings, undefined, false);
}

/** The Resend Domains API. Managing domains needs a full-access key. */
export function resendDomainApi(): DomainApi {
  const key =
    process.env.RESEND_DOMAINS_API_KEY?.trim() ||
    process.env.RESEND_API_KEY?.trim();
  const unavailable = () =>
    new AppError(
      503,
      "Domain setup isn't available right now. Email support@yeswell.co.",
    );
  async function call(path: string, init: RequestInit = {}, raw = false) {
    if (!key) throw unavailable();
    const res = await fetch(`https://api.resend.com${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!raw && (res.status === 401 || res.status === 403)) throw unavailable();
    return res;
  }
  const parse = (d: {
    id: string;
    name: string;
    status: string;
    records?: {
      type?: string;
      record?: string;
      name: string;
      value: string;
      priority?: number;
      status: string;
    }[];
  }): ResendDomain => ({
    id: d.id,
    name: d.name.toLowerCase(),
    status: d.status,
    records: (d.records ?? []).map((r) => ({
      type: r.type ?? r.record ?? "",
      name: r.name,
      value: r.value,
      ...(r.priority === undefined ? {} : { priority: r.priority }),
      status: r.status,
    })),
  });
  return {
    async create(name) {
      const res = await call(
        "/domains",
        { method: "POST", body: JSON.stringify({ name }) },
        true,
      );
      if (!res.ok) {
        // Resend answers a domain already in the account with a validation
        // error ("has been registered already"); its status code has varied.
        const text = await res.text();
        if (/already|registered|exists/i.test(text)) throw new DomainTaken();
        if (res.status === 401 || res.status === 403) throw unavailable();
        if (res.status === 422 || res.status === 400)
          throw new AppError(
            400,
            "That domain can't be added. Check it and try again.",
          );
      }
      if (!res.ok)
        throw new AppError(502, "Couldn't add the domain. Try again.");
      return parse(await res.json());
    },
    async get(id) {
      const res = await call(`/domains/${encodeURIComponent(id)}`);
      if (res.status === 404) return null;
      if (!res.ok)
        throw new AppError(502, "Couldn't check the domain. Try again.");
      return parse(await res.json());
    },
    async verify(id) {
      await call(`/domains/${encodeURIComponent(id)}/verify`, {
        method: "POST",
      });
    },
    async remove(id) {
      const res = await call(`/domains/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 404)
        throw new AppError(502, "Couldn't remove the domain. Try again.");
    },
  };
}

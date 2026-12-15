import type { Actor, Proposal } from "./model";
import type { WorkspaceSettings } from "./workspace";
import { afterLocalDays } from "./reminder-time";
import { quoteSublines } from "./quote-model";
import { subscriptionNotLinked } from "./stripe-subscription-link";
export const listViews = [
  "Active",
  "All",
  "Drafts",
  "Sent",
  "Viewed",
  "Not viewed",
  "Expiring",
  "Won",
  "Needs countersign",
  "Lost",
  "Billing issues",
  "Archived",
  "Imported",
] as const;
export const viewKey = (name: string) =>
  name.toLowerCase().replaceAll(" ", "-");
export const needsCountersign = (p: Proposal) =>
  !!p.client_signed_at &&
  !p.signers.some((s) => s.role === "company") &&
  p.source === "native" &&
  !p.archived_at;
export const quickBooksInvoiceTiming =
  "After both sides sign, one-time fees are invoiced from QuickBooks.";
export const oneTimeInvoiceLines = (p: Proposal) =>
  quoteSublines(p.versions.at(-1)?.quote ?? p.quote, true).filter(
    (line) => line.interval === "one_time",
  );
export const waitingForInvoiceCountersignature = (p: Proposal) =>
  !!p.client_signed_at &&
  !p.signers.some((signer) => signer.role === "company") &&
  p.source === "native" &&
  oneTimeInvoiceLines(p).length > 0 &&
  !p.billing_links.some(
    (link) =>
      link.provider === "qbo" &&
      (link.status === "succeeded" || link.external_object_id),
  );
/** A fingerprint of the proposal's billing state: it changes when a link
 * or billing job changes, so a resolved problem that recurs shows again. */
export const billingStateKey = (p: Proposal) =>
  [
    ...p.billing_links.map((l) => `${l.provider}:${l.status}:${l.attempts}`),
    ...p.jobs
      .filter((j) => j.kind === "billing" && j.status !== "done")
      .map((j) => `${j.id}:${j.attempts}`),
  ].join(",");
/** Someone marked this billing problem as handled outside Yeswell. */
export const billingResolved = (p: Proposal) =>
  !!p.billing_resolved && p.billing_resolved.key === billingStateKey(p);
export const billingIssues = (p: Proposal) => {
  const waiting = waitingForInvoiceCountersignature(p);
  return (
    p.billing_links.some(
      (l) =>
        (!waiting || l.provider !== "qbo") &&
        (l.status === "failed" || l.status === "needs_review"),
    ) ||
    p.jobs.some(
      (j) =>
        j.kind === "billing" &&
        !!j.last_error &&
        j.status !== "done" &&
        (!waiting ||
          (j.payload.provider !== "qbo" &&
            j.last_error !== "Billing failed: qbo")),
    )
  );
};
export const billingOpen = (p: Proposal) =>
  p.billing_links.some(
    (l) => l.status !== "succeeded" || l.metadata?.requires_checkout === true,
  ) || p.jobs.some((j) => j.kind === "billing" && j.status !== "done");
/** What billing is waiting on, in the words of the proposal's Billing
 * section: the client's checkout or approval, else billing still running.
 * The client-wait states use the same warning color everywhere. */
export function billingWait(p: Proposal) {
  const stripe = p.billing_links.find((l) => l.provider === "stripe");
  if (stripe?.metadata?.requires_checkout === true)
    return ((stripe.metadata.approval ?? []) as unknown[]).length &&
      !((stripe.metadata.checkout ?? []) as unknown[]).length
      ? "Waiting for client approval"
      : "Waiting for checkout";
  return billingOpen(p) ? "Billing in progress" : undefined;
}
export const canCountersign = (
  p: Proposal,
  user: Actor,
  settings?: WorkspaceSettings | null,
) =>
  needsCountersign(p) &&
  !!settings?.company_signatory?.authorized_user_ids.includes(
    user.actor.slice(6),
  );
export function inView(p: Proposal, view: string) {
  if (view === "archived")
    return (
      !!p.archived_at || (p.status === "archived" && p.source === "native")
    );
  if (view === "imported") return p.source === "proposify_import";
  if (
    p.archived_at ||
    p.source === "proposify_import" ||
    p.status === "archived"
  )
    return false;
  return (
    {
      // Owner 9 Dec: the default view leaves out lost proposals.
      active: p.status !== "declined",
      all: true,
      drafts: p.status === "draft",
      sent: ["sent", "viewed"].includes(p.status),
      viewed: p.status === "viewed",
      "not-viewed": p.status === "sent",
      won: ["signed_by_client", "completed"].includes(p.status),
      "needs-countersign": needsCountersign(p),
      lost: p.status === "declined",
      "billing-issues":
        (billingIssues(p) && !billingResolved(p)) || subscriptionNotLinked(p),
    }[view] ?? false
  );
}
export function nextAction(p: Proposal) {
  if (p.archived_at || p.source === "proposify_import")
    return "Read-only record";
  if (needsCountersign(p)) return "You countersign";
  if (billingIssues(p)) return "You review billing";
  if (p.status === "draft")
    return p.ai_unreviewed ? "You review the AI draft" : "You finish and send";
  if (p.status === "viewed") return "Client decides | link opened";
  if (p.status === "sent") return "Client opens the link";
  if (p.status === "declined" || p.status === "expired")
    return "Duplicate to try again";
  const wait = billingWait(p);
  if (wait === "Waiting for checkout") return "Client completes checkout";
  if (wait === "Waiting for client approval") return "Client approves billing";
  if (wait) return "Billing is being set up";
  return "Nothing left to do";
}

export function expiringWithinSevenDays(
  p: Proposal,
  now = Date.now(),
  timezone = p.workspace_settings?.timezone ?? "UTC",
) {
  const expiry = Date.parse(
    p.published_state
      ? (p.published_state.valid_until ?? "")
      : (p.valid_until ?? ""),
  );
  return (
    p.source === "native" &&
    !p.archived_at &&
    ["sent", "viewed"].includes(p.status) &&
    expiry > now &&
    expiry <=
      Date.parse(afterLocalDays(new Date(now).toISOString(), 7, timezone))
  );
}

export const unfinishedJobs = (p: Proposal) =>
  p.jobs.filter((j) => j.status !== "done");

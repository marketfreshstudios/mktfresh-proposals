import type { Proposal } from "./model";
import type { WorkspaceSettings } from "./workspace";

type SendingSettings = Pick<WorkspaceSettings, "email" | "sending_domain">;
export function workspaceSecuritySender(settings: SendingSettings) {
  const domain = settings.sending_domain?.toLowerCase();
  if (!domain) return null;
  return settings.email.split("@").at(-1)?.toLowerCase() === domain
    ? settings.email
    : `notifications@${domain}`;
}

/**
 * Client email for a workspace without its own sending domain goes out from
 * Yeswell's address under the sender's name; replies go to the sender.
 */
export function yeswellAddress() {
  const address = process.env.YESWELL_NOTIFICATIONS_EMAIL?.trim();
  return address && /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(address)
    ? address
    : null;
}

export function staffFromAddress(email: string, settings: SendingSettings) {
  if (!email) return null;
  if (!settings.sending_domain) return yeswellAddress();
  return email.split("@").at(-1)?.toLowerCase() ===
    settings.sending_domain.toLowerCase()
    ? email
    : workspaceSecuritySender(settings);
}
export type ProposalSender = {
  user_id: string;
  display_name: string;
  email: string;
  from_email?: string;
  company_name: string;
  sending_domain: string;
  /** Sent from Yeswell's address because the workspace has no own domain. */
  via_yeswell?: boolean;
  job_title?: string;
  phone?: string;
  photo_path?: string;
  /** The email signature at send time, shown under the note. */
  signature?: string;
};
export function emailIdentity(p: Proposal) {
  const sender = p.sender;
  const name = sender
    ? sender.via_yeswell
      ? `${sender.display_name} at ${sender.company_name} via Yeswell`
      : sender.from_email
        ? sender.display_name
        : `${sender.display_name} | ${sender.company_name}`
    : undefined;
  const email = sender?.email;
  if (!name || !email)
    throw new Error(
      "Choose a staff sender by sending or re-sending this proposal first",
    );
  const from = sender?.from_email ?? email;
  if (/[\r\n]/.test(name + email + from))
    throw new Error("Invalid email sender");
  return {
    from: `${JSON.stringify(name)} <${from}>`,
    reply_to:
      from === email && p.workspace_settings?.email_reply_to === "workspace"
        ? p.workspace_settings.email
        : email,
  };
}
export function staffRecipients(p: Proposal) {
  return [
    ...new Set(
      p.owner?.email
        ? [p.owner.email]
        : p.notification_emails?.length
          ? p.notification_emails
          : p.sender
            ? [p.sender.email]
            : [p.workspace_settings?.email ?? ""],
    ),
  ].filter(Boolean);
}

/**
 * Emails to the agency's own team come from Yeswell, not the agency, once the
 * yeswell.co sending domain is verified: set YESWELL_NOTIFICATIONS_EMAIL
 * (e.g. notifications@yeswell.co). Unset, team email keeps the workspace
 * sender. Client email always comes from the agency.
 */
export function yeswellFrom(name = "Yeswell") {
  const address = yeswellAddress();
  if (!address) return null;
  if (/[\r\n]/.test(name)) return null;
  return `${JSON.stringify(name)} <${address}>`;
}

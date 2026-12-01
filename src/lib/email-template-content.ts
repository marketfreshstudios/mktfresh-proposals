import { validateInlineSizes, inlineSizeHtml } from "./inline-font-size";
import { z } from "zod";
import { check, type Proposal, type RichText } from "./model";
import { escape, variables } from "./presentation";
export const emailFields = {
  "team.name": "Team member name",
  "team.email": "Team member email",
  "team.role": "Team member role",
  "job.name": "Job name",
  "job.summary": "Job failure summary",
  "client.first_name": "Client first name",
  "client.full_name": "Client full name",
  "client.name": "Client company, or name if no company",
  "client.company": "Client company",
  "sender.name": "Sender name",
  "workspace.name": "Workspace name",
  "proposal.title": "Proposal title",
  "proposal.validity": "Validity sentence",
  "proposal.date": "Proposal date",
  "quote.one_time_total": "One-time total",
  "quote.monthly_total": "Monthly total",
  "quote.yearly_total": "Yearly total",
  "quote.selected_items": "Selected products",
};
export const plainBody = (text: string): RichText => ({
  type: "doc",
  content: text.split(/\n\s*\n/).map((text) => ({
    type: "paragraph",
    content: text ? [{ type: "text", text }] : [],
  })),
});
/** Alignment of the heading under the logo. Its size and weight are text
    formatting (font size and bold marks), edited like the body. */
export type EmailTitleStyle = { align: "left" | "center" | "right" };
export const defaultTitleStyle: EmailTitleStyle = { align: "left" };
const bold = [{ type: "bold" }];
export const titleDoc = (text: string, marks: RichText["marks"] = bold) =>
  ({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: text
          ? [{ type: "text", text, ...(marks?.length ? { marks } : {}) }]
          : [],
      },
    ],
  }) as RichText;
/** Headings saved as text (1 Dec) become formatted text. */
export function normalizeTitle(
  title: unknown,
  style: unknown,
): { title: RichText; title_style: EmailTitleStyle } {
  const s = (style ?? {}) as {
    align?: string;
    size?: string;
    bold?: boolean;
  };
  const align = s.align === "center" || s.align === "right" ? s.align : "left";
  if (typeof title !== "string")
    return { title: title as RichText, title_style: { align } };
  const marks: NonNullable<RichText["marks"]> = [];
  if (s.bold !== false) marks.push({ type: "bold" });
  if (s.size === "small" || s.size === "medium")
    marks.push({
      type: "fontSize",
      attrs: { size: s.size === "small" ? 20 : 28 },
    });
  return { title: titleDoc(title.trim(), marks), title_style: { align } };
}
/** The plain text of a heading, fields left as {{tokens}}. */
export function titleText(title: RichText): string {
  if (title.type === "variable") return `{{${String(title.attrs?.path)}}}`;
  if (title.type === "text") return title.text ?? "";
  return (title.content ?? []).map(titleText).join("");
}
/** Client emails can change or remove the heading under the logo. */
export function editableTitle(t: { staff: boolean }) {
  return !t.staff;
}
const def = (
  key: string,
  name: string,
  subject: string,
  body: string,
  label: string,
  staff = false,
) => ({
  key,
  name,
  subject,
  body: plainBody(body),
  button_label: label,
  // The heading under the logo. Empty means no heading.
  title: titleDoc(
    key === "question_reply"
      ? "A reply to your question"
      : "{{proposal.title}}",
  ),
  title_style: { ...defaultTitleStyle } as EmailTitleStyle,
  staff,
  version_id: null as string | null,
  updated_at: null as string | null,
  updated_by: null as string | null,
});
export const emailDefaults = [
  def(
    "proposal_sent",
    "Proposal sent",
    "{{proposal.title}}",
    "Hi {{client.first_name}},\n\nYour proposal is ready. It sets out the scope, the next steps and the agreement.\n\n{{proposal.validity}}\n\nPlease take a look, and reply if you have any questions.",
    "View proposal",
  ),
  def(
    "question_reply",
    "Proposal question reply",
    "You have a reply to your proposal question",
    "You have a reply from {{workspace.name}}. Open your secure proposal link to read it.",
    "View reply",
  ),
  def(
    "staff_question",
    "New proposal question",
    "New question from {{client.name}}",
    "A client asked a question about {{proposal.title}}. Open the proposal record to read it and reply.",
    "Open question",
    true,
  ),
  def(
    "reminder_unopened",
    "Reminder | unopened",
    "Reminder: {{proposal.title}}",
    "Hi {{client.first_name}},\n\nHere’s a reminder that your proposal is ready whenever you are.\n\n{{proposal.validity}}\n\nPlease reply if you have any questions.",
    "View proposal",
  ),
  def(
    "reminder_viewed",
    "Reminder | viewed, not signed",
    "Any questions about {{proposal.title}}?",
    "Hi {{client.first_name}},\n\nI’m following up on the proposal you viewed. If anything needs clarification, just reply to this email.\n\n{{proposal.validity}}",
    "View proposal",
  ),
  def(
    "signed_copy",
    "Signed copy (client)",
    "Your signed copy: {{proposal.title}}",
    "Hi {{client.first_name}},\n\nThank you for signing. Your signed copy is attached, and our company countersignature is next.\n\nYou can also open the secure proposal to read or download your copy.",
    "View signed copy",
  ),
  def(
    "billing_setup",
    "Finish billing setup",
    "Finish billing setup: {{proposal.title}}",
    "Hi {{client.first_name}},\n\nYour proposal is signed. There’s one more step to finish setting up the recurring services you chose.\n\nOpen the secure proposal to review the billing details and continue.",
    "Finish billing setup",
  ),
  def(
    "completed",
    "Countersigned / completed",
    "Your completed agreement: {{proposal.title}}",
    "Hi {{client.first_name}},\n\nYour proposal is now signed by both parties. The completed copy is attached for your records.\n\nThank you for choosing {{workspace.name}}.",
    "View completed copy",
  ),
  def(
    "billing_complete",
    "Billing setup completed",
    "Billing is set up: {{proposal.title}}",
    "Hi {{client.first_name}},\n\nYour recurring services are set up. The confirmed details are below.",
    "View your signed proposal",
  ),
  def(
    "staff_billing_complete",
    "Client completed billing setup",
    "{{client.name}} finished billing setup",
    "{{client.full_name}} at {{client.company}} completed billing setup. The confirmed details are below.",
    "Review proposal",
    true,
  ),
  def(
    "billing_updated",
    "Subscription updated",
    "Billing updated: {{proposal.title}}",
    "Hi {{client.first_name}},\n\nThe recurring services in your signed proposal have been added to your subscription. You can review the agreed services in your proposal.\n\nAny one-time fees are invoiced separately.",
    "View proposal",
  ),
  def(
    "staff_viewed",
    "Client opened proposal",
    "👀 {{client.name}} is reading your proposal",
    "{{client.full_name}} just opened {{proposal.title}}. Fingers crossed!",
    "See the proposal",
    true,
  ),
  def(
    "staff_signed",
    "Client signed",
    "🎉 {{client.name}} signed!",
    "Nice work. {{client.full_name}} just signed {{proposal.title}}.\n\nOne step left: add your countersignature to make it official. Then you both get the completed copy.",
    "Review and countersign",
    true,
  ),
  def(
    "staff_countersign_reminder",
    "Countersign reminder",
    "Countersignature still needed: {{client.name}}",
    "{{client.full_name}} at {{client.company}} has signed. The agreement is waiting for the company countersignature.",
    "Review and countersign",
    true,
  ),
  def(
    "staff_completed",
    "Agreement completed",
    "Agreement completed: {{client.name}}",
    "The client and company signatures have been recorded. The completed agreement is available on the proposal record.",
    "Review proposal",
    true,
  ),
  def(
    "staff_declined",
    "Client declined",
    "{{client.name}} declined the proposal",
    "{{client.full_name}} at {{client.company}} declined the proposal.",
    "Review proposal",
    true,
  ),
  def(
    "staff_billing_failed",
    "Job needs attention",
    "{{job.name}} needs attention: {{client.name}}",
    "{{job.summary}}",
    "Open proposal",
    true,
  ),
  def(
    "staff_copy",
    "Signed document copy",
    "Signed copy: {{client.name}}",
    "A signed document copy is attached. The proposal record contains the signatures and full evidence.",
    "Review proposal",
    true,
  ),
  def(
    "team_invite",
    "Team invite",
    "You're invited to {{workspace.name}}",
    "Hi {{team.name}},\n\n{{sender.name}} invited you to {{workspace.name}} as {{team.role}}. Choose your password to get started.\n\nIf this link has expired, ask your admin to resend the invitation.",
    "Set your password",
    true,
  ),
  def(
    "team_password_reset",
    "Team password reset",
    "Reset your password for {{workspace.name}}",
    "Hi {{team.name}},\n\n{{sender.name}} sent you a password reset for {{workspace.name}}. Choose a new password using the button below.\n\nIf this link has expired, ask your admin to resend it.",
    "Set your password",
    true,
  ),
];
export function editableEmail(t: { staff: boolean; key: string }) {
  return (
    !t.staff ||
    ["staff_billing_failed", "team_invite", "team_password_reset"].includes(
      t.key,
    )
  );
}
export const oldJobEmailDefault = {
  subject: "Billing needs attention: {{proposal.title}}",
  body: plainBody(
    "Background work needs attention. Open the proposal record to review the billing or document job and retry when ready.",
  ),
  button_label: "Review proposal",
};
export type EmailTemplate = (typeof emailDefaults)[number];
export function definition(key: string) {
  const t = emailDefaults.find((t) => t.key === key);
  check(t, "Unknown email template", 404);
  return structuredClone(t);
}
export function emailValues(p: Proposal) {
  const all = variables(p);
  return Object.fromEntries(
    Object.keys(emailFields).map((k) => [
      k,
      all[k] ??
        (
          {
            "client.name":
              p.client.company ||
              [p.client.first_name, p.client.last_name]
                .filter(Boolean)
                .join(" "),
            "team.name": "Jamie Example",
            "team.email": "staff@example.test",
            "team.role": "Staff",
            "job.name": "Signed PDF and certificate",
            "job.summary":
              "Signed PDF and certificate could not finish. Retry the PDF job from the proposal record.",
          } as Record<string, string>
        )[k] ??
        "",
    ]),
  );
}
export function resolveEmailText(text: string, map?: Record<string, string>) {
  const rendered = text.replace(/{{\s*([^{}]*?)\s*}}/g, (_, raw) => {
    const key = raw.trim();
    check(Object.hasOwn(emailFields, key), `Unknown email field: ${key}`);
    return map ? (map[key] ?? "") : `{{${key}}}`;
  });
  check(
    !/[{}]{2}/.test(text.replace(/{{\s*[^{}]*?\s*}}/g, "")),
    "Invalid email field: check the {{field.name}} spelling",
  );
  return rendered;
}
const safeLink = (href: string) => {
  check(
    !/{{|}}/.test(href),
    "Fields cannot be used in link destinations; the primary link is managed automatically",
  );
  try {
    const u = new URL(href);
    check(
      u.protocol === "https:" || u.protocol === "mailto:",
      "Email links must use HTTPS or mailto",
    );
    if (u.protocol === "mailto:")
      check(
        z.email().safeParse(u.pathname).success,
        "Enter a valid email link",
      );
    check(
      !/^\/(?:p|api\/public)\//.test(u.pathname),
      "The proposal link is managed by the primary button; remove this manually entered link",
    );
    return u.href;
  } catch (e) {
    throw e instanceof Error ? e : new Error("Invalid email link");
  }
};
export function validateEmailBody(body: RichText) {
  let size = 0,
    count = 0;
  function visit(n: RichText, depth = 0) {
    check(n && typeof n === "object", "Invalid email content");
    check(
      n.content === undefined || Array.isArray(n.content),
      "Invalid email content",
    );
    check(
      n.marks === undefined || Array.isArray(n.marks),
      "Invalid email formatting",
    );
    check(depth < 16 && ++count <= 1000, "Email body is too complex");
    check(
      [
        "doc",
        "paragraph",
        "text",
        "hardBreak",
        "bulletList",
        "orderedList",
        "listItem",
        "variable",
      ].includes(n.type),
      `Unsupported email content: ${n.type}`,
    );
    if (n.type === "variable")
      resolveEmailText(`{{${String(n.attrs?.path ?? "")}}}`);
    if (n.text) {
      size += n.text.length;
      resolveEmailText(n.text);
    }
    for (const m of n.marks ?? []) {
      check(m && typeof m === "object", "Invalid email formatting");
      check(
        ["bold", "italic", "link", "fontSize"].includes(m.type),
        `Unsupported email formatting: ${m.type}`,
      );
      if (m.type === "link") safeLink(String(m.attrs?.href ?? ""));
    }
    validateInlineSizes(n.marks);
    for (const c of n.content ?? []) visit(c, depth + 1);
  }
  visit(body);
  check(
    body.type === "doc" && size <= 20000,
    "Email body must be a document under 20,000 characters",
  );
  return body;
}
export function validateTemplate(input: unknown, key?: string) {
  const t = z
    .object({
      subject: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .refine((v) => !/[\r\n]/.test(v), "Subject must be one line"),
      body: z.custom<RichText>((v) => typeof v === "object" && v !== null),
      button_label: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .refine((v) => !/[\r\n{}]/.test(v), "Button label must be plain text"),
      title: z
        .union([
          z.string().max(200),
          z.custom<RichText>((v) => typeof v === "object" && v !== null),
        ])
        .optional(),
      title_style: z
        .object({
          align: z.enum(["left", "center", "right"]),
          // Earlier heading settings, converted to formatting.
          size: z.enum(["small", "medium", "large"]).optional(),
          bold: z.boolean().optional(),
        })
        .strict()
        .optional(),
    })
    .strict()
    .parse(input);
  resolveEmailText(t.subject);
  const heading =
    t.title === undefined ? undefined : normalizeTitle(t.title, t.title_style);
  if (heading) validateEmailTitle(heading.title);
  validateEmailBody(t.body);
  if (key === "question_reply") {
    const allowed = new Set(["workspace.name", "sender.name"]);
    const fields = (text: string) => {
      for (const match of text.matchAll(/{{\s*([^{}]*?)\s*}}/g))
        check(
          allowed.has(match[1].trim()),
          "Question replies can use Workspace name and Sender name only.",
        );
    };
    const visit = (node: RichText) => {
      if (node.type === "variable") fields(`{{${String(node.attrs?.path)}}}`);
      if (node.text) fields(node.text);
      for (const child of node.content ?? []) visit(child);
    };
    fields(t.subject);
    if (heading) visit(heading.title);
    visit(t.body);
  }
  const { title: _title, title_style: _style, ...rest } = t;
  return {
    ...rest,
    ...(heading
      ? { title: heading.title, title_style: heading.title_style }
      : t.title_style
        ? { title_style: normalizeTitle("", t.title_style).title_style }
        : {}),
  };
}
/** One line of formatted text: bold, italic, links, font sizes and fields. */
export function validateEmailTitle(title: RichText) {
  validateEmailBody(title);
  const blocks = title.content ?? [];
  check(
    title.type === "doc" &&
      blocks.length <= 1 &&
      blocks.every((b) => b.type === "paragraph") &&
      !JSON.stringify(title).includes('"hardBreak"'),
    "Title must be one line",
  );
  check(titleText(title).length <= 200, "Title must be under 200 characters");
}
/** The heading's inline HTML (no paragraph wrapper) and plain text. */
export function renderEmailTitle(
  title: RichText,
  map: Record<string, string>,
): { html: string; text: string } {
  const { html, text } = renderEmailBody(title, map);
  return {
    // Email clients don't support min()/var(): sizes are plain px here.
    html: html
      .replace(/^<p[^>]*>/, "")
      .replace(/<\/p>$/, "")
      .replace(
        /font-size:min\((\d+)px,var\(--inline-font-max,\d+px\)\)/g,
        "font-size:$1px",
      ),
    text: text.trim(),
  };
}
export function renderEmailBody(
  body: RichText,
  map: Record<string, string>,
): { html: string; text: string } {
  function render(n: RichText): { html: string; text: string } {
    if (n.type === "variable")
      return render({
        ...n,
        type: "text",
        text: `{{${String(n.attrs?.path)}}}`,
      });
    if (n.type === "text") {
      let text = resolveEmailText(n.text ?? "", map),
        html = escape(text).replaceAll("\n", "<br>");
      for (const m of n.marks ?? []) {
        if (m.type === "bold") html = `<strong>${html}</strong>`;
        if (m.type === "italic") html = `<em>${html}</em>`;
        if (m.type === "fontSize") html = inlineSizeHtml(html, m.attrs?.size);
        if (m.type === "link") {
          const href = safeLink(String(m.attrs?.href));
          html = `<a href="${escape(href)}" style="color:#365c4a;text-decoration:underline">${html}</a>`;
          text += ` (${href})`;
        }
      }
      return { html, text };
    }
    if (n.type === "hardBreak") return { html: "<br>", text: "\n" };
    const children = (n.content ?? []).map(render),
      text = children.map((c) => c.text).join("");
    if (!text.trim()) return { html: "", text: "" };
    const html = children.map((c) => c.html).join("");
    if (n.type === "paragraph")
      return {
        html: `<p style="margin:0 0 18px;font-size:16px;line-height:26px">${html}</p>`,
        text: text + "\n\n",
      };
    if (n.type === "listItem")
      return {
        html: `<li style="margin:0 0 8px;font-size:16px;line-height:26px">${html}</li>`,
        text: text,
      };
    if (n.type === "bulletList" || n.type === "orderedList")
      return {
        html: `<${n.type === "bulletList" ? "ul" : "ol"} style="margin:0 0 18px;padding-left:24px">${html}</${n.type === "bulletList" ? "ul" : "ol"}>`,
        text:
          children
            .map(
              (c, i) =>
                `${n.type === "orderedList" ? `${i + 1}.` : "•"} ${c.text.trim()}`,
            )
            .join("\n") + "\n\n",
      };
    return { html, text };
  }
  const r = render(body);
  return { html: r.html, text: r.text.trim() };
}

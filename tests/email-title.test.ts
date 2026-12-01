import { expect, it } from "vitest";
import { setup, staff } from "./helpers";
import {
  emailTemplates,
  renderTemplate,
  saveEmailTemplate,
  validateTemplate,
  titleDoc,
} from "../src/lib/email-templates";
import { emailIsDefault } from "../src/lib/email-editor";
import type { RichText } from "../src/lib/model";

const heading = (content: RichText[]): RichText => ({
  type: "doc",
  content: [{ type: "paragraph", content }],
});

it("client emails render a formatted heading with alignment, and can drop it", async () => {
  const { repo, draft } = await setup();
  let t = (await emailTemplates(repo)).find((t) => t.key === "proposal_sent")!;
  expect(t.title).toEqual(titleDoc("{{proposal.title}}"));
  let html = renderTemplate(t, draft).html;
  expect(html).toContain(`><strong>${draft.title}</strong></h1>`);
  t = await saveEmailTemplate(repo, staff, "proposal_sent", {
    subject: t.subject,
    body: t.body,
    button_label: t.button_label,
    title: heading([
      { type: "text", text: "Plan for " },
      {
        type: "text",
        text: "{{client.company}}",
        marks: [{ type: "italic" }, { type: "fontSize", attrs: { size: 24 } }],
      },
    ]),
    title_style: { align: "right" },
  });
  expect(emailIsDefault(t)).toBe(false);
  html = renderTemplate(t, draft).html;
  expect(html).toContain("text-align:right");
  expect(html).toContain("font-weight:400");
  // Plain px sizes: email clients don't support min() or var().
  expect(html).toContain(
    'Plan for <span data-inline-size="24" style="font-size:24px;line-height:normal"><em>Acme &amp; Sons</em></span></h1>',
  );
  t = await saveEmailTemplate(repo, staff, "proposal_sent", {
    subject: t.subject,
    body: t.body,
    button_label: t.button_label,
    title: titleDoc(""),
  });
  expect(renderTemplate(t, draft).html).not.toContain("<h1");
  t = await saveEmailTemplate(repo, staff, "proposal_sent", {}, true);
  expect(t.title).toEqual(titleDoc("{{proposal.title}}"));
  expect(emailIsDefault(t)).toBe(true);
});

it("headings are one line, with known fields only, and limited fields in question replies", () => {
  const base = {
    subject: "Hi",
    body: { type: "doc", content: [] },
    button_label: "Go",
  };
  expect(() =>
    validateTemplate({
      ...base,
      title: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "a" }] },
          { type: "paragraph", content: [{ type: "text", text: "b" }] },
        ],
      },
    }),
  ).toThrow("one line");
  expect(() =>
    validateTemplate({ ...base, title: titleDoc("{{client.nope}}") }),
  ).toThrow("Unknown email field");
  expect(() =>
    validateTemplate(
      { ...base, title: titleDoc("{{client.first_name}}") },
      "question_reply",
    ),
  ).toThrow("Question replies");
});

it("headings saved as text with size and bold become formatting", async () => {
  const { repo, draft } = await setup();
  const t = (await emailTemplates(repo)).find(
    (t) => t.key === "proposal_sent",
  )!;
  await repo.saveEmailTemplate(
    {
      ...t,
      title: "Hello {{client.company}}",
      title_style: { size: "medium", align: "center", bold: false },
      id: crypto.randomUUID(),
    } as any,
    {
      id: crypto.randomUUID(),
      type: "email_template_saved",
      actor: "system",
      ip: "",
      user_agent: "",
      created_at: new Date().toISOString(),
      metadata: {},
    } as any,
  );
  const loaded = (await emailTemplates(repo)).find(
    (t) => t.key === "proposal_sent",
  )!;
  expect(loaded.title_style).toEqual({ align: "center" });
  expect(loaded.title).toEqual(
    titleDoc("Hello {{client.company}}", [
      { type: "fontSize", attrs: { size: 28 } },
    ]),
  );
  expect(renderTemplate(loaded, draft).html).toContain("text-align:center");
});

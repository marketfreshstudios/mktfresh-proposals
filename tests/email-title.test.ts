import { expect, it } from "vitest";
import { setup, staff } from "./helpers";
import {
  emailTemplates,
  renderTemplate,
  saveEmailTemplate,
  validateTemplate,
} from "../src/lib/email-templates";
import { emailIsDefault } from "../src/lib/email-editor";

it("client emails render their saved heading and style, and can drop the heading", async () => {
  const { repo, draft } = await setup();
  let t = (await emailTemplates(repo)).find((t) => t.key === "proposal_sent")!;
  expect(t.title).toBe("{{proposal.title}}");
  let html = renderTemplate(t, draft).html;
  expect(html).toContain(`>${draft.title}</h1>`);
  expect(html).toContain("font-size:34px");
  t = await saveEmailTemplate(repo, staff, "proposal_sent", {
    subject: t.subject,
    body: t.body,
    button_label: t.button_label,
    title: "Plan for {{client.company}}",
    title_style: { size: "small", align: "center", bold: false },
  });
  expect(emailIsDefault(t)).toBe(false);
  html = renderTemplate(t, draft).html;
  expect(html).toContain(`>Plan for Acme &amp; Sons</h1>`);
  expect(html).toMatch(
    /font-size:22px;line-height:28px;font-weight:400;text-align:center/,
  );
  expect(html).toContain("email-title-small");
  t = await saveEmailTemplate(repo, staff, "proposal_sent", {
    subject: t.subject,
    body: t.body,
    button_label: t.button_label,
    title: "",
  });
  const rendered = renderTemplate(t, draft);
  expect(rendered.html).not.toContain("<h1");
  expect(rendered.text).not.toContain(draft.title + "\n");
  // Reset brings the default heading back.
  t = await saveEmailTemplate(repo, staff, "proposal_sent", {}, true);
  expect(t.title).toBe("{{proposal.title}}");
  expect(emailIsDefault(t)).toBe(true);
});

it("rejects multi-line titles, unknown fields and fields a question reply can't use", () => {
  const base = {
    subject: "Hi",
    body: { type: "doc", content: [] },
    button_label: "Go",
  };
  expect(() => validateTemplate({ ...base, title: "a\nb" })).toThrow(
    "one line",
  );
  expect(() => validateTemplate({ ...base, title: "{{client.nope}}" })).toThrow(
    "Unknown email field",
  );
  expect(() =>
    validateTemplate(
      { ...base, title: "{{client.first_name}}" },
      "question_reply",
    ),
  ).toThrow("Question replies");
});

it("templates saved before editable headings keep the default heading", async () => {
  const { repo } = await setup();
  const t = (await emailTemplates(repo)).find(
    (t) => t.key === "proposal_sent",
  )!;
  const { title: _t, title_style: _s, ...old } = t;
  await repo.saveEmailTemplate(
    { ...old, id: crypto.randomUUID() } as any,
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
  expect(loaded.title).toBe("{{proposal.title}}");
  expect(loaded.title_style).toEqual({
    size: "large",
    align: "left",
    bold: true,
  });
});

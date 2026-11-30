import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

// Owner report (30 Nov): the Terms page ended after clause 7 with half a page
// empty. Nested clause rows inherited the whole contract's space before in
// the measuring copy, so the editor thought clause 8 didn't fit.
const terms = {
  id: "terms-block",
  text: "Terms",
  type: "contract",
  clauses: [
    {
      id: "terms-1",
      body: "We'll deliver the work described in this proposal. Anything not listed is out of scope. If you'd like to change the scope, we'll agree the change and any cost in writing before we start it.",
      heading: "1. Scope of work",
      show_when: null,
    },
    {
      id: "terms-2",
      body: "You'll give us the content, access and feedback we need on time. If something we need is late, the timeline moves by the same amount.",
      heading: "2. Your responsibilities",
      show_when: null,
    },
    {
      id: "terms-3",
      body: "One-time fees are invoiced and due within 14 days. Recurring fees are billed monthly in advance. If a payment is more than 15 days late, we may pause work until it's paid.",
      heading: "3. Payment",
      show_when: null,
    },
    {
      id: "terms-4",
      body: "Dates in this proposal are estimates. Neither of us is responsible for delays caused by things outside our reasonable control.",
      heading: "4. Timeline and delays",
      show_when: null,
    },
    {
      id: "terms-5",
      body: "Once you've paid in full, you own the finished work we create for you. We keep the right to use our general tools, methods and know-how, and we may show the work in our portfolio unless you ask us not to.",
      heading: "5. Ownership",
      show_when: null,
    },
    {
      id: "terms-6",
      body: "Hosting, domains, plugins and other services from other companies have their own terms and fees. We're not responsible for their outages or changes.",
      heading: "6. Third-party services",
      show_when: null,
    },
    {
      id: "terms-7",
      body: "We'll each keep the other's private business information private, and use it only for this work.",
      heading: "7. Confidentiality",
      show_when: null,
    },
    {
      id: "terms-8",
      body: "We'll fix defects in our work that you report within 30 days of delivery, at no charge. Apart from that, our total liability under this agreement is limited to the fees you paid us in the 3 months before the claim.",
      heading: "8. Warranty and liability",
      show_when: null,
    },
    {
      id: "terms-10",
      body: "This agreement is governed by the laws of the State of South Carolina.",
      heading: "9. Governing law",
      show_when: null,
    },
    {
      id: "terms-11",
      body: "This signed proposal is the whole agreement between us about this work and replaces earlier discussions.",
      heading: "10. Entire agreement",
      show_when: null,
    },
  ],
};

test("contract clauses are measured with print spacing, so a clause that fits stays on the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page, false, {
    content: [
      { id: crypto.randomUUID(), type: "heading", text: "Overview", level: 1 },
      { id: crypto.randomUUID(), type: "paragraph", text: "Intro." },
      { id: crypto.randomUUID(), type: "page_break" },
      terms,
      {
        id: crypto.randomUUID(),
        type: "heading",
        text: "Ready to get started?",
        level: 1,
      },
      { id: crypto.randomUUID(), type: "paragraph", text: "Sign below." },
    ] as any,
  });
  await page.goto(`/proposals/${f.draft.id}`);
  const paper = page.locator("[data-pagination]").first();
  await expect
    .poll(
      async () =>
        JSON.parse((await paper.getAttribute("data-pagination")) ?? "{}").pages,
    )
    .toBeGreaterThan(1);
  const plan = JSON.parse((await paper.getAttribute("data-pagination"))!);
  const parts = plan.starts.filter((s: any) => s.part).map((s: any) => s.part);
  // Clause 8 fits under clause 7 on the Terms page.
  expect(parts).not.toContain("terms-8");
  // And the PDF agrees: the planned pages don't overflow.
  await page.getByRole("button", { name: "Preview PDF" }).first().click();
  await expect
    .poll(() => f.renders.length, { timeout: 60000 })
    .toBeGreaterThan(0);
  expect((f.renders.at(-1) as any).layout.overflow_pages ?? []).toEqual([]);
});

import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

for (const width of [1440, 390])
  test(`Terms clauses in a draft are edited in place at ${width}px`, async ({
    page,
  }, info) => {
    const contract = crypto.randomUUID();
    const f = await editorFixture(page, false, {
      content: [
        { id: crypto.randomUUID(), type: "heading", text: "Scope", level: 1 },
        {
          id: contract,
          type: "contract",
          text: "Terms",
          clauses: [
            {
              id: crypto.randomUUID(),
              heading: "Payment",
              body: "Invoices are due in 30 days.",
              show_when: null,
            },
            {
              id: crypto.randomUUID(),
              heading: "Ownership",
              body: "You own the site after final payment.",
              show_when: null,
            },
          ],
        },
        { id: crypto.randomUUID(), type: "signature_block", role: "client" },
      ],
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/proposals/${f.draft.id}`);
    await page
      .locator(".editor-page-sheets[data-layout-settled=true]")
      .waitFor();
    const body = page.getByRole("textbox", { name: "Clause 1 body" });
    await expect(body).toHaveText("Invoices are due in 30 days.");
    // Opening the draft doesn't mark the Terms as edited.
    await page.waitForTimeout(500);
    expect(
      f.active().content.find((b: { id?: string }) => b.id === contract)
        ?.contract_edited,
    ).toBeFalsy();
    await body.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" Late fees apply after 45 days.");
    await expect(body).toHaveText(
      "Invoices are due in 30 days. Late fees apply after 45 days.",
    );
    await expect
      .poll(
        () =>
          f.active().content.find((b: { id?: string }) => b.id === contract)
            ?.clauses?.[0]?.body,
      )
      .toBe("Invoices are due in 30 days. Late fees apply after 45 days.");
    expect(
      f.active().content.find((b: { id?: string }) => b.id === contract)
        ?.contract_edited,
    ).toBe(true);
    // The other clause is untouched.
    expect(
      f.active().content.find((b: { id?: string }) => b.id === contract)
        ?.clauses?.[1]?.body,
    ).toBe("You own the site after final payment.");
    await body.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`terms-edit-${width}.png`) });
  });

test("the Clause settings body looks like an input box", async ({
  page,
}, info) => {
  const f = await editorFixture(page, false, {
    content: [
      {
        id: crypto.randomUUID(),
        type: "contract",
        text: "Terms",
        clauses: [
          {
            id: crypto.randomUUID(),
            heading: "Payment",
            body: "Invoices are due in 30 days.",
            show_when: null,
          },
        ],
      },
      { id: crypto.randomUUID(), type: "signature_block", role: "client" },
    ],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/proposals/${f.draft.id}`);
  await page.locator(".editor-page-sheets[data-layout-settled=true]").waitFor();
  const frame = page.getByRole("group", {
    name: "Proposal clause 1",
    exact: true,
  });
  await frame.focus();
  await frame.getByRole("button", { name: "Clause settings" }).click();
  const box = page
    .locator(".field .plain-clause-text")
    .filter({ has: page.getByRole("textbox", { name: "Clause body" }) });
  await expect(box).toHaveCSS("border-top-style", "solid");
  await expect(box).not.toHaveCSS("border-top-width", "0px");
  await page.screenshot({ path: info.outputPath("clause-settings-1440.png") });
});

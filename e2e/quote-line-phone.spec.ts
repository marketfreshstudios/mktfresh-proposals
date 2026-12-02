import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

test("on a phone, a second tap on a quote line opens it in Quote", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 1000 });
  const id = crypto.randomUUID();
  const f = await editorFixture(page, false, {
    content: [{ id, type: "pricing_table" }],
  });
  await page.goto(`/proposals/${f.draft.id}`);
  const line = page
    .locator(`[data-block-id="block-${id}"] .quote-line-editable`)
    .first();
  const sheet = page.locator("dialog[data-phone-tools]");
  await line.click();
  await expect(
    page.getByRole("button", { name: "Delete block", exact: true }),
  ).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await line.click();
  await expect(sheet).toBeVisible();
  const itemId = await line.getAttribute("data-item-id");
  await expect(
    sheet.locator(`.quote-row[data-item-id="${itemId}"]`),
  ).toHaveAttribute("data-expanded", "true");
});

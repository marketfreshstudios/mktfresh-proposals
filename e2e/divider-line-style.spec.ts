import { expect, test } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

// Owner 10 Dec: an added divider showed as an empty block, and the line
// couldn't be styled. It now draws a line with its own Line style settings.
test("a divider draws a line and its line style can be changed", async ({
  page,
}) => {
  const f = await editorFixture(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/proposals/${f.draft.id}`);
  await expect(
    page.locator(".quote-workspace:not(.editor-loading)"),
  ).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("tab", { name: "Blocks", exact: true })
    .filter({ visible: true })
    .click();
  await page.getByRole("menuitem", { name: "Divider" }).click();
  const line = page.locator(".divider-block hr.divider-line");
  await expect(line).toHaveCount(1);
  await expect(line).toHaveCSS("border-top-width", "1px");
  await expect(line).toHaveCSS("border-top-style", "solid");

  await line.click();
  await page.getByRole("button", { name: "Line style" }).click();
  const sheet = page.locator("dialog.block-style-sheet[open]");
  await expect(
    sheet.getByRole("heading", { name: "Line style" }),
  ).toBeVisible();
  await sheet.getByRole("combobox", { name: "Thickness" }).selectOption("4");
  await sheet
    .getByRole("combobox", { name: "Line", exact: true })
    .selectOption("dashed");
  await sheet.getByRole("combobox", { name: "Alignment" }).selectOption("left");
  await sheet.getByRole("slider", { name: "Width" }).fill("50");
  await sheet.getByRole("combobox", { name: "Space above" }).selectOption("l");
  await expect(line).toHaveCSS("border-top-width", "4px");
  await expect(line).toHaveCSS("border-top-style", "dashed");
  await expect(line).toHaveCSS("margin-left", "0px");
  const [lineBox, pageBox] = await Promise.all([
    line.boundingBox(),
    page.locator(".divider-block").boundingBox(),
  ]);
  expect(Math.round((lineBox!.width / pageBox!.width) * 100)).toBe(50);
  await expect(sheet.locator(".divider-style-preview hr")).toHaveCSS(
    "border-top-style",
    "dashed",
  );
});

import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";

test("block menu items each show an icon with the label right beside it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page);
  await page.goto(`/proposals/${f.draft.id}`);
  const block = f.content[1];
  const frame = page.locator(`[data-block-id="block-${block.id}"]`);
  await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await frame.focus();
  await expect(frame).toHaveAttribute("data-selected", "true");
  await frame
    .getByRole("button", { name: "More block actions", exact: true })
    .click();
  const item = page.getByRole("menuitem", {
    name: "Start on next page",
    exact: true,
  });
  await expect(item).toBeVisible();
  const [icon, label] = await Promise.all([
    item.locator("svg, i").first().boundingBox(),
    item.getByText("Start on next page").boundingBox(),
  ]);
  // The label starts right after the icon, not at the far edge.
  expect(label!.x - (icon!.x + icon!.width)).toBeLessThan(20);
  const select = page.getByRole("menuitem", { name: "Select more" });
  const [selectIcon, selectLabel] = await Promise.all([
    select.locator("svg").boundingBox(),
    select.getByText("Select more").boundingBox(),
  ]);
  expect(selectLabel!.x - (selectIcon!.x + selectIcon!.width)).toBeLessThan(20);
  // Every item in the menu has an icon beside its label.
  const items = page
    .getByRole("menu", { name: "More block actions" })
    .getByRole("menuitem");
  const count = await items.count();
  expect(count).toBeGreaterThan(3);
  for (let i = 0; i < count; i++)
    await expect(items.nth(i).locator("svg")).toHaveCount(1);
  if (process.env.EDITOR_POLISH_CAPTURE === "1") {
    mkdirSync("docs/screenshots/editor-polish", { recursive: true });
    await page
      .getByRole("menu", { name: "More block actions" })
      .screenshot({ path: "docs/screenshots/editor-polish/block-menu.png" });
  }
});

import { test, expect, type Page } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

const settled = (page: Page) =>
  page.locator(".editor-page-sheets[data-layout-settled=true]").waitFor();

for (const width of [1440, 390])
  test(`a typed font size applies to the cover title at ${width}px`, async ({
    page,
  }, info) => {
    const f = await editorFixture(page, false, {});
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/proposals/${f.draft.id}`);
    await settled(page);
    const title = page.locator(".cover-title-line").first().locator(".tiptap");
    await title.click();
    await page.keyboard.press("ControlOrMeta+a");
    const size = page
      .getByRole("button", { name: /^Size (Default|Mixed|[0-9]+)$/ })
      .filter({ visible: true })
      .first();
    await size.click();
    const field = page.getByRole("spinbutton").filter({ visible: true });
    await expect(field).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`size-menu-${width}.png`),
    });
    // Out of range shows a message and changes nothing.
    await field.fill("300");
    await field.press("Enter");
    await expect(
      page
        .locator(".inline-size-custom [role=alert]")
        .filter({ visible: true }),
    ).toHaveText("Enter a whole number from 6 to 200.");
    await expect(title.locator("[data-inline-size]")).toHaveCount(0);
    await field.fill("64");
    await field.press("Enter");
    await expect(title.locator('[data-inline-size="64"]').first()).toHaveCSS(
      "font-size",
      "64px",
    );
    await expect(size).toHaveAccessibleName("Size 64");
    await expect
      .poll(() =>
        JSON.stringify(
          f.active().cover?.elements?.find((e) => e.kind === "title")?.content,
        ),
      )
      .toContain('"size":64');
    await page.screenshot({
      path: info.outputPath(`cover-64-${width}.png`),
    });
  });

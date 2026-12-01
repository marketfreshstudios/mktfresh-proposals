import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";

const capture = process.env.PANEL_RESIZE_CAPTURE === "1";
const shots = "docs/screenshots/panel-resize";

test("the docked tools panel drags wider from its default width, never narrower, and keeps the width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page, false, {
    content: [
      { id: crypto.randomUUID(), type: "heading", text: "Overview", level: 1 },
      { id: crypto.randomUUID(), type: "pricing_table" },
    ],
  });
  await page.goto(`/proposals/${f.draft.id}`);
  const panel = page.locator("aside.editor-sidepanel");
  const handle = panel.getByRole("separator", { name: /resize/i });
  await expect(handle).toBeVisible();
  const before = (await panel.boundingBox())!;
  expect(Math.round(before.width)).toBe(380);

  // Dragging right cannot make it narrower than the default.
  const grip = (await handle.boundingBox())!;
  const y = grip.y + 200;
  await page.mouse.move(grip.x + 3, y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 120, y, { steps: 4 });
  await page.mouse.up();
  expect(Math.round((await panel.boundingBox())!.width)).toBe(380);

  // Dragging left widens it.
  await page.mouse.move(grip.x + 3, y);
  await page.mouse.down();
  await page.mouse.move(grip.x - 197, y, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await panel.boundingBox())!.width))
    .toBe(580);
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/wider-1440.png` });
  }

  // It never passes half the window.
  await handle.focus();
  await page.keyboard.press("End");
  await expect
    .poll(async () => Math.round((await panel.boundingBox())!.width))
    .toBe(720);

  // Keyboard and double-click both work, and the width survives a reload.
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => Math.round((await panel.boundingBox())!.width))
    .toBe(696);
  await page.reload();
  await expect
    .poll(async () => Math.round((await panel.boundingBox())!.width))
    .toBe(696);
  await panel.getByRole("separator", { name: /resize/i }).dblclick();
  await expect
    .poll(async () => Math.round((await panel.boundingBox())!.width))
    .toBe(380);
});

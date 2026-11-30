import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";

const capture = process.env.EDITOR_LOCK_CAPTURE === "1";
const shots = "docs/screenshots/editor-lock";
const since = () => new Date(Date.now() - 4.5 * 60_000).toISOString();
const franz = () => ({
  mine: false,
  holder: { name: "Franz", same_user: false, since: since() },
  taken_from: null,
});

/** Mock the lock service. `state` decides each answer. */
async function lockRoute(
  page: Page,
  answer: (method: string, body: any) => unknown,
) {
  const calls: { method: string; body: any }[] = [];
  await page.route("**/api/editor-lock/**", async (route) => {
    const req = route.request();
    const body = req.method() === "POST" ? req.postDataJSON() : null;
    calls.push({ method: req.method(), body });
    await route.fulfill({ json: answer(req.method(), body) ?? {} });
  });
  return calls;
}

test("a proposal someone else is editing opens view only, and Take over reloads it for editing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page);
  let taken = false;
  const calls = await lockRoute(page, (method, body) =>
    taken || body?.force
      ? ((taken = true), { mine: true, holder: null, taken_from: "Franz" })
      : franz(),
  );
  await page.goto(`/proposals/${f.draft.id}`);
  const notice = page.locator(".editor-notice-lock");
  await expect(notice).toContainText(
    "Franz is editing this proposal (opened 4 min ago).",
  );
  await expect(page.locator(".editor-paper .tiptap").first()).toHaveAttribute(
    "contenteditable",
    "false",
  );
  await expect(page.locator(".editor-save-status")).toContainText("View only");
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/proposal-held-1440.png` });
  }
  await notice.getByRole("button", { name: "View only" }).click();
  await expect(notice).toContainText("View only. Franz is editing");
  await expect(
    notice.getByRole("button", { name: "Take over editing" }),
  ).toBeVisible();
  if (capture)
    await page.screenshot({ path: `${shots}/proposal-view-only-1440.png` });
  await notice.getByRole("button", { name: "Take over editing" }).click();
  await page.waitForLoadState("load");
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".editor-paper .tiptap").first()).toHaveAttribute(
    "contenteditable",
    "true",
  );
  expect(calls.some((c) => c.body?.force === true)).toBe(true);
  // The same tab keeps its session across the reload.
  const sessions = new Set(
    calls.filter((c) => c.body?.session).map((c) => c.body.session),
  );
  expect(sessions.size).toBe(1);
});

test("an editor whose lock was taken stops saving and says who took over", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page);
  let lost = false;
  await lockRoute(page, () =>
    lost
      ? {
          mine: false,
          holder: { name: "Jonathan", same_user: false, since: since() },
          taken_from: null,
        }
      : { mine: true, holder: null, taken_from: null },
  );
  await page.route("**/api/proposals/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    lost = true;
    await route.fulfill({
      status: 423,
      json: { error: "Jonathan took over editing" },
    });
  });
  await page.goto(`/proposals/${f.draft.id}`);
  const text = page.locator(".editor-paper .tiptap").nth(1);
  await expect(text).toHaveAttribute("contenteditable", "true");
  await text.click();
  await page.keyboard.type(" More.");
  const notice = page.locator(".editor-notice-lock");
  await expect(notice).toContainText(
    "Jonathan took over editing. Everything you saved is kept.",
  );
  await expect(text).toHaveAttribute("contenteditable", "false");
  if (capture)
    await page.screenshot({ path: `${shots}/proposal-taken-1440.png` });
});

test("the same person in a second tab, and a template in Studio, get the same notice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const f = await editorFixture(page);
  await lockRoute(page, () => ({
    mine: false,
    holder: { name: "Alex Morgan", same_user: true, since: since() },
    taken_from: null,
  }));
  await page.goto(`/proposals/${f.draft.id}`);
  const notice = page.locator(".editor-notice-lock");
  await expect(notice).toContainText(
    "You have this proposal open in another tab (opened 4 min ago).",
  );
  await expect(notice.getByRole("button", { name: "Edit here" })).toBeVisible();
  if (capture)
    await page.screenshot({ path: `${shots}/proposal-second-tab-375.png` });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.unroute("**/api/editor-lock/**");
  await lockRoute(page, () => franz());
  const template = (await f.repo.entities<any>("templates"))[0];
  await page.goto(`/studio/templates/${template.id}`);
  await expect(notice).toContainText(
    "Franz is editing this template (opened 4 min ago).",
  );
  await expect(
    page.locator(".template-paged-paper .tiptap").first(),
  ).toHaveAttribute("contenteditable", "false");
  if (capture)
    await page.screenshot({ path: `${shots}/template-held-1440.png` });
});

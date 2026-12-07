import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

test("Workspace opens on Business details", async ({ page }) => {
  await editorFixture(page, false, {});
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/workspace");
  const nav = page.getByRole("navigation", { name: "Workspace sections" });
  await expect(
    nav.getByRole("button", { name: "Business details", exact: true }),
  ).toHaveAttribute("aria-current", /.+/);
  await expect(
    page.getByRole("textbox", { name: "Legal business name" }),
  ).toBeVisible();
});

test("the company signature shows the legal business name", async ({
  page,
}) => {
  const companyId = crypto.randomUUID();
  const f = await editorFixture(page, false, {
    content: [
      { id: crypto.randomUUID(), type: "paragraph", text: "Scope." },
      { id: crypto.randomUUID(), type: "signature_block", role: "client" },
      { id: companyId, type: "signature_block", role: "company" },
    ],
  });
  const settings = f.active().workspace_settings!;
  settings.company_name = "Example Studio";
  settings.business_name = "Example Studio Holdings LLC";
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/proposals/${f.draft.id}`);
  await page.locator(".editor-page-sheets[data-layout-settled=true]").waitFor();
  const block = page.locator(`[data-block-id="block-${companyId}"]`);
  await block.scrollIntoViewIfNeeded();
  await expect(block).toContainText("Example Studio Holdings LLC");
  await page.screenshot({
    path: test.info().outputPath("company-signature-1440.png"),
  });
});

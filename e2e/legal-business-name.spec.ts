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
  // Owner 10 Dec: outside legal areas clients see the name without "LLC".
  await expect(page.locator(".document-end")).toContainText(
    "From Example Studio",
  );
  await expect(page.locator(".document-end")).not.toContainText("LLC");
  await page.screenshot({
    path: test.info().outputPath("company-signature-1440.png"),
  });
});

test("Business details has a Business name and a Legal business name", async ({
  page,
}) => {
  await editorFixture(page, false, {});
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/studio/workspace");
  const name = page.getByRole("textbox", {
    name: "Business name",
    exact: true,
  });
  const legal = page.getByRole("textbox", { name: "Legal business name" });
  await expect(name).toBeVisible();
  await expect(legal).toBeVisible();
  await legal.fill("Northwind Creative LLC");
  await expect(name).toHaveAttribute("placeholder", "Northwind Creative");
});

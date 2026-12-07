import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";
import { openEditorPanel } from "./editor-ui";

for (const width of [1440, 390])
  test(`Edit client from the proposal updates it right away at ${width}px`, async ({
    page,
  }, info) => {
    const f = await editorFixture(page, false, {});
    const { first_name, email, company } = f.draft.client;
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/proposals/${f.draft.id}`);
    await page
      .locator(".editor-page-sheets[data-layout-settled=true]")
      .waitFor();
    await openEditorPanel(page, "Send");
    const edit = page
      .getByRole("button", { name: "Edit client", exact: true })
      .filter({ visible: true });
    await expect(edit).toBeVisible();
    await expect(
      page
        .getByRole("button", { name: "Change client", exact: true })
        .filter({ visible: true }),
    ).toBeVisible();
    await page.screenshot({ path: info.outputPath(`send-links-${width}.png`) });
    await edit.click();
    const modal = page.getByRole("dialog", { name: `Edit ${company}` });
    await expect(modal).toBeVisible();
    await modal
      .getByRole("textbox", { name: "Last name", exact: true })
      .fill("Van Doren");
    await modal
      .getByRole("button", { name: "Save client", exact: true })
      .click();
    await expect(modal).toHaveCount(0);
    // The proposal shows the new name without a reload.
    await expect(
      page.getByRole("textbox", { name: "To" }).filter({ visible: true }),
    ).toHaveValue(`${first_name} Van Doren <${email}>`);
    await expect.poll(() => f.active().client.last_name).toBe("Van Doren");
    // No false "unsaved changes" afterwards.
    await expect(page.getByText(/We found unsaved changes/)).toHaveCount(0);
  });

test("Edit client sits in the editor menu and on the proposal details page", async ({
  page,
}, info) => {
  const f = await editorFixture(page, false, {});
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/proposals/${f.draft.id}`);
  await page.locator(".editor-page-sheets[data-layout-settled=true]").waitFor();
  await page.locator(".editor-header-more").click();
  await page.getByRole("menuitem", { name: "Edit client…" }).click();
  const modal = page.getByRole("dialog", {
    name: `Edit ${f.draft.client.company}`,
  });
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.goto(`/proposals/${f.draft.id}?view=record`);
  const details = page.locator(".record-details-client");
  await expect(
    details.getByRole("button", { name: "Edit client", exact: true }),
  ).toBeVisible();
  await expect(
    details.getByRole("button", { name: "Change client", exact: true }),
  ).toBeVisible();
  await details.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("details-1440.png") });
  await details
    .getByRole("button", { name: "Edit client", exact: true })
    .click();
  await modal
    .getByRole("textbox", { name: "Last name", exact: true })
    .fill("Van Doren");
  await modal.getByRole("button", { name: "Save client", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(details).toContainText("Van Doren");
});

for (const width of [1440, 390])
  test(`the client signature block's edit bar offers Edit client at ${width}px`, async ({
    page,
  }, info) => {
    const f = await editorFixture(page, false, {});
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/proposals/${f.draft.id}`);
    await page
      .locator(".editor-page-sheets[data-layout-settled=true]")
      .waitFor();
    const signature = f
      .active()
      .content.find(
        (b: { type: string; role?: string }) =>
          b.type === "signature_block" && b.role === "client",
      )!;
    const block = page.locator(`[data-block-id="block-${signature.id}"]`);
    await block.scrollIntoViewIfNeeded();
    await block.click();
    const action = page
      .getByRole("button", { name: "Edit client details", exact: true })
      .filter({ visible: true });
    await expect(action).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`signature-bar-${width}.png`),
    });
    await action.click();
    const modal = page.getByRole("dialog", {
      name: `Edit ${f.draft.client.company}`,
    });
    await expect(modal).toBeVisible();
    await modal
      .getByRole("textbox", { name: "Last name", exact: true })
      .fill("Van Doren");
    await modal
      .getByRole("button", { name: "Save client", exact: true })
      .click();
    await expect(modal).toHaveCount(0);
    await expect(block).toContainText("Van Doren");
  });

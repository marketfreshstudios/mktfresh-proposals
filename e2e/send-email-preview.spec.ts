import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";
import { staff } from "../tests/helpers";
import { emailStudioPreview } from "../src/lib/email-studio";

const capture = process.env.SEND_PREVIEW_CAPTURE === "1";
const shots = "docs/screenshots/send-email-preview";

test("the Send panel shows the email exactly as the client gets it, with the signature and button", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  const f = await editorFixture(page);
  const bodies: any[] = [];
  await page.route(
    "**/api/email-templates/proposal_sent/preview",
    async (route) => {
      const body = route.request().postDataJSON();
      bodies.push(body);
      const { result } = await emailStudioPreview(
        f.repo,
        { get: async () => new Uint8Array(), put: async () => {} } as any,
        { ...staff, workspace_id: f.repo.workspaceId } as any,
        "proposal_sent",
        body,
        false,
        async () => [
          {
            user_id: staff.actor.slice(6),
            display_name: "Alex Morgan",
            email: "staff@example.test",
          },
        ],
      );
      await route.fulfill({ json: result });
    },
  );
  await page.goto(`/proposals/${f.draft.id}`);
  await page
    .locator(".editor-document-header")
    .getByRole("button", { name: "Review & send", exact: true })
    .click();
  const preview = page.frameLocator('iframe[title="Email preview"]');
  await expect(preview.locator(".email-signature")).toContainText(
    "Alex Morgan",
  );
  await expect(preview.locator(".email-cta")).toHaveText("View proposal");
  await expect(
    page.getByRole("link", { name: "Edit Send proposal email template" }),
  ).toHaveAttribute("href", "/studio/emails/proposal_sent");
  await expect(
    page.getByRole("link", { name: "Edit email signature" }),
  ).toHaveAttribute("href", "/account#account-email-signature");
  // Even in dark mode, the preview shows the light email.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(preview.locator(".email-card").first()).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  expect(bodies.at(-1)).toMatchObject({
    proposal_id: f.draft.id,
    sender_id: staff.actor.slice(6),
  });
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.locator(".send-email-preview").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/send-panel-1440.png` });
  }
});

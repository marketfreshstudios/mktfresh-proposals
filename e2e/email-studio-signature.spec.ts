import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import sharp from "sharp";
import { setup, staff } from "../tests/helpers";
import { emailTemplates, saveEmailTemplate } from "../src/lib/email-templates";
import { emailStudioPreview } from "../src/lib/email-studio";
import { saveStaffAccount } from "../src/lib/staff-account";

const capture = process.env.EMAIL_SIGNATURE_CAPTURE === "1";
const shots = "docs/screenshots/email-studio-signature";

test("the Proposal sent template shows the sender's photo, the proposal title as a field and an editable body", async ({
  page,
}) => {
  const { repo, settings, members, draft } = await setup();
  const photo = await sharp({
    create: {
      width: 256,
      height: 256,
      channels: 3,
      background: { r: 54, g: 92, b: 74 },
    },
  })
    .png()
    .toBuffer();
  const photoPath = `${repo.workspaceId}/staff-photos/${staff.actor.slice(6)}/photo.png`;
  await saveStaffAccount(
    repo,
    { ...staff, workspace_id: repo.workspaceId } as any,
    {
      photo_path: photoPath,
      email_signature: "Alex Morgan\nExample Studio\nstaff@example.test",
    },
  );
  const storage = {
    put: async () => {},
    get: async (path: string) =>
      path === photoPath ? new Uint8Array(photo) : new Uint8Array(),
  };
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/").filter(Boolean).slice(1);
    let value: unknown = [];
    if (path[0] === "auth")
      value = {
        user: staff,
        settings,
        staff: members,
        app_url: "http://127.0.0.1:3100",
        signatory_version: "fixture",
      };
    else if (path[0] === "email-templates") {
      if (req.method() === "GET") value = await emailTemplates(repo);
      else if (path[2] === "preview") {
        const result = await emailStudioPreview(
          repo,
          storage as any,
          staff,
          path[1],
          req.postDataJSON(),
        );
        value = { ...result.result, values: result.values };
      } else
        value = await saveEmailTemplate(
          repo,
          staff,
          path[1],
          req.postDataJSON(),
        );
    } else if (path[0] === "proposals")
      value = path[1] ? draft : { items: [draft], total: 1 };
    else if (path[0] === "connections")
      value = { stripe: true, qbo: false, email: false, mock: true };
    await route.fulfill({ json: value });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/studio/emails/proposal_sent");
  const canvas = page.locator(".email-real-renderer");
  // The sender's photo loads in the preview.
  const img = canvas.locator(".email-signature img");
  await expect(img).toBeVisible();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  expect((await img.boundingBox())!.width).toBe(40);
  // The text sits right beside the photo.
  const text = (await canvas.locator(".email-signature p").boundingBox())!;
  expect(text.x - (await img.boundingBox())!.x).toBeLessThan(64);
  // The heading is the proposal title, shown as a field.
  await expect(
    canvas.locator('.email-title [data-field="proposal.title"]'),
  ).toHaveText("Proposal title");
  // The body is editable.
  const body = page.getByRole("textbox", { name: "Email body", exact: true });
  await expect(body).toHaveAttribute("contenteditable", "true");
  await expect(
    canvas.getByRole("link", { name: "Edit email signature" }),
  ).toHaveAttribute("href", "/account#account-email-signature");
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/proposal-sent-1440.png` });
  }
  await body.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Thanks!");
  await expect(body).toContainText("Thanks!");
  await page.getByRole("button", { name: "Show values", exact: true }).click();
  await expect(canvas.locator(".email-title")).toHaveText("Your next project");
});

test("the email title can be edited, styled, removed and added back", async ({
  page,
}) => {
  const { repo, settings, members, draft } = await setup();
  const storage = { put: async () => {}, get: async () => new Uint8Array() };
  const saves: any[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.split("/").filter(Boolean).slice(1);
    let value: unknown = [];
    if (path[0] === "auth")
      value = {
        user: staff,
        settings,
        staff: members,
        app_url: "http://127.0.0.1:3100",
        signatory_version: "fixture",
      };
    else if (path[0] === "email-templates") {
      if (req.method() === "GET") value = await emailTemplates(repo);
      else if (path[2] === "preview") {
        const result = await emailStudioPreview(
          repo,
          storage as any,
          staff,
          path[1],
          req.postDataJSON(),
        );
        value = { ...result.result, values: result.values };
      } else {
        saves.push(req.postDataJSON());
        value = await saveEmailTemplate(
          repo,
          staff,
          path[1],
          req.postDataJSON(),
        );
      }
    } else if (path[0] === "proposals")
      value = path[1] ? draft : { items: [draft], total: 1 };
    else if (path[0] === "connections")
      value = { stripe: true, qbo: false, email: false, mock: true };
    await route.fulfill({ json: value });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/studio/emails/proposal_sent");
  const canvas = page.locator(".email-real-renderer");
  const title = page.getByRole("textbox", { name: "Email title", exact: true });
  await expect(title.locator('[data-field="proposal.title"]')).toHaveText(
    "Proposal title",
  );
  await title.click();
  const bar = page.getByRole("toolbar", { name: "Email title formatting" });
  // The same formatting as the body: font size, bold, italic, link, field.
  for (const name of ["Size Default", "Bold", "Italic", "Link", "Insert field"])
    await expect(bar.getByRole("button", { name, exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Bulleted list" })).toHaveCount(
    0,
  );
  const h1 = canvas.locator("h1.email-title");
  await page.keyboard.press("ControlOrMeta+a");
  await bar.getByRole("button", { name: "Size Default", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "24 px" }).click();
  await expect(title.locator('[data-inline-size="24"]')).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+a");
  await bar.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(title.locator("strong")).toHaveCount(0);
  for (const align of ["center", "right"] as const) {
    await bar
      .getByRole("button", { name: `Align ${align}`, exact: true })
      .click();
    await expect(h1).toHaveCSS("text-align", align);
  }
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/title-styled-1440.png` });
  }
  await expect(page.locator(".email-title-edit")).toBeVisible();
  await bar.getByRole("button", { name: "Remove title", exact: true }).click();
  await expect(h1).toHaveCount(0);
  const add = canvas.getByRole("button", { name: "Add title", exact: true });
  await expect(add).toBeVisible();
  if (capture)
    await page.screenshot({ path: `${shots}/title-removed-1440.png` });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => JSON.stringify(saves.at(-1)?.title))
    .toContain('"content":[]');
  await add.click();
  await expect(title.locator('[data-field="proposal.title"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(() => saves.at(-1)?.title_style)
    .toEqual({ align: "right" });
});

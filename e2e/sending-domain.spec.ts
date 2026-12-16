import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { emailEditorFixture } from "./email-editor-fixture";

const out = process.env.CAPTURE_SENDING_DOMAIN;
async function shot(page: Page, name: string) {
  if (out)
    await page
      .locator(".sending-domain")
      .screenshot({ path: `${out}/${name}.png`, animations: "disabled" });
}

const records = [
  {
    type: "MX",
    name: "send",
    value: "feedback-smtp.us-east-1.amazonses.com",
    priority: 10,
    status: "not_started",
  },
  {
    type: "TXT",
    name: "send",
    value: "v=spf1 include:amazonses.com ~all",
    status: "verified",
  },
  {
    type: "TXT",
    name: "resend._domainkey",
    value:
      "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDGnorthstarstudioexamplekeyvalue",
    status: "not_started",
  },
];
const setup = (status: "waiting" | "verified" | "failed") => ({
  domain: "northstar.studio",
  resend_id: "d1",
  status,
  records,
  checked_at: "2026-12-15T18:00:00.000Z",
});

test("Email sending: own domain is used only once verified", async ({
  page,
}) => {
  await emailEditorFixture(page);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    let state: { domain: string; setup: unknown } = {
      domain: "",
      setup: null,
    };
    const posted: unknown[] = [];
    await page.route("**/api/sending-domain**", async (route) => {
      const r = route.request();
      if (r.method() === "POST" && r.url().endsWith("/sending-domain")) {
        posted.push(r.postDataJSON());
        state = { domain: "", setup: setup("waiting") };
      } else if (r.url().endsWith("/check"))
        state = { domain: "northstar.studio", setup: setup("verified") };
      else if (r.method() === "DELETE") state = { domain: "", setup: null };
      await new Promise((x) => setTimeout(x, 150));
      await route.fulfill({ json: state });
    });
    await page.goto("/studio/workspace?view=email-sending");
    const panel = page.locator(".sending-domain");
    await expect(
      panel.getByRole("heading", { name: "Your own sending domain" }),
    ).toBeVisible();
    await expect(
      panel.getByText(/Proposals send from Yeswell’s address/),
    ).toBeVisible();
    await shot(page, `none-${width}`);
    await panel.getByLabel("Domain").fill("NorthStar.studio");
    await panel.getByRole("button", { name: "Add domain" }).click();
    await expect(panel.getByText("Waiting for DNS")).toBeVisible();
    expect(posted).toEqual([{ domain: "NorthStar.studio" }]);
    await expect(
      panel.getByRole("row").filter({ has: page.getByRole("cell") }),
    ).toHaveCount(3);
    await expect(
      panel.getByRole("button", { name: "Copy TXT value" }).first(),
    ).toBeVisible();
    await expect(
      panel.getByText(/Proposals send through Yeswell/),
    ).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include(".sending-domain").analyze())
        .violations,
    ).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await shot(page, `waiting-${width}`);
    await panel.getByRole("button", { name: "Check now" }).click();
    await expect(panel.getByText("Verified")).toBeVisible();
    await expect(
      panel.getByText("Proposals send from this domain."),
    ).toBeVisible();
    await expect(panel.getByRole("table")).toHaveCount(0);
    await shot(page, `verified-${width}`);
    await panel.getByRole("button", { name: "Remove domain" }).click();
    await expect(
      panel.getByRole("button", { name: "Add domain" }),
    ).toBeVisible();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("Email sending: a plan without the own-domain add-on falls back to Yeswell", async ({
  page,
}) => {
  await emailEditorFixture(page);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    let state: unknown = {
      domain: "",
      setup: setup("verified"),
      allowed: false,
    };
    await page.route("**/api/sending-domain**", (route) =>
      route.fulfill({ json: state }),
    );
    await page.goto("/studio/workspace?view=email-sending");
    const panel = page.locator(".sending-domain");
    await expect(panel.getByText("Not on your plan")).toBeVisible();
    await expect(
      panel.getByText(/proposals send through Yeswell/),
    ).toBeVisible();
    await expect(
      panel.getByRole("link", { name: "Go to Billing" }),
    ).toHaveAttribute("href", "/billing");
    await expect(panel.getByRole("table")).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).include(".sending-domain").analyze())
        .violations,
    ).toEqual([]);
    await shot(page, `paused-${width}`);
    state = { domain: "", setup: null, allowed: false };
    await page.goto("/studio/workspace?view=email-sending");
    await expect(
      panel.getByText(/Your plan doesn’t include your own domain/),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: "Add domain" })).toHaveCount(
      0,
    );
    await expect(
      panel.getByRole("link", { name: "Go to Billing" }),
    ).toBeVisible();
    await shot(page, `not-on-plan-${width}`);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

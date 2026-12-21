import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { sentProposal } from "./sent-proposal-fixture";

const shots = "docs/screenshots/expiry-from-overview";
const capture = async (page: import("@playwright/test").Page, name: string) => {
  if (process.env.CAPTURE_EXPIRY !== "1") return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png` });
};

test("the overview changes and removes a sent proposal's expiry, and the client link follows", async ({
  page,
}) => {
  const p = await sentProposal(page.request);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/proposals/${p.id}`);
  const expires = page.locator(".record-details-expires");
  await expect(expires).toBeVisible();
  await capture(page, "overview-1440");
  await expires.getByRole("button", { name: "Change date" }).click();
  const sheet = page.getByRole("dialog", { name: "Change expiry date" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet.getByRole("textbox", { name: "Valid until" }).fill("2030-06-15");
  await capture(page, "sheet-1440");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(expires).toContainText("Jun 15, 2030");
  let client = await (
    await page.request.get(`/api/public/${p.token}`, {
      headers: { Cookie: "" },
    })
  ).json();
  expect(client.valid_until).toMatch(/^2030-06-1[56]T/);

  await expires.getByRole("button", { name: "Change date" }).click();
  await sheet.getByRole("button", { name: /Clear valid until/ }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(expires).toContainText("No expiry");
  client = await (await page.request.get(`/api/public/${p.token}`)).json();
  expect(client.valid_until).toBeNull();
  await expect(page.getByText("Expiry date removed")).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await page
    .locator(".record-details-expires")
    .getByRole("button", { name: "Change date" })
    .click();
  await expect(sheet).toBeVisible();
  await capture(page, "sheet-375");
});

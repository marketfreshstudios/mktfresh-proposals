import { test, expect } from "@playwright/test";

const plans = (names: [string, number][]) =>
  names.map(([name, amount]) => ({
    name,
    amount,
    currency: "USD",
    interval: "month",
    interval_count: 1,
    status: "active",
  }));
const client = (
  n: number,
  company: string,
  email: string,
  extra: Record<string, unknown>,
) => ({
  id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
  company,
  first_name: "",
  last_name: "",
  email,
  phone: "",
  address: {},
  notes: "",
  qbo_customer_id: null,
  stripe_customer_id: null,
  ...extra,
});

for (const width of [1440, 375])
  test(`Import from Stripe adds clients and shows each client's plan at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const clients = [
      client(1, "Birch Outfitters", "owner@birch.test", {
        stripe_customer_id: "cus_birch",
        stripe_plans: plans([
          ["Hosted Essentials", 2500],
          ["Care Standard", 8500],
        ]),
      }),
      client(2, "Cedar Studio", "hello@cedar.test", {
        stripe_customer_id: "cus_cedar",
        stripe_plans: [],
      }),
      client(3, "Maple Dental", "office@maple.test", {}),
    ];
    let synced = 0;
    await page.route("**/api/clients", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: clients })
        : route.continue(),
    );
    await page.route("**/api/connections", (route) =>
      route.fulfill({
        json: { stripe: true, qbo: false, email: true, mock: true },
      }),
    );
    await page.route("**/api/clients/stripe-sync", async (route) => {
      synced++;
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({
        json: {
          created: 12,
          linked: 3,
          updated: 1,
          synced_at: new Date().toISOString(),
          review: [
            {
              customer_id: "cus_x",
              name: "Cedar Studio",
              email: "billing@cedar-other.test",
              reason: "A client named Cedar Studio has a different email",
            },
            {
              customer_id: "cus_y",
              name: "cus_y",
              email: null,
              reason: "No email in Stripe",
            },
          ],
        },
      });
    });
    await page.goto("/clients");
    const row = (name: string) =>
      page.locator(".client-table-row").filter({ hasText: name });
    await expect(row("Birch Outfitters")).toContainText(
      "Hosted Essentials | Care Standard",
    );
    await expect(row("Cedar Studio")).toContainText("No current plan");
    await expect(row("Maple Dental")).toContainText(
      "Not billed through Stripe",
    );
    const button = page.getByRole("button", {
      name: "Import from Stripe",
      exact: true,
    });
    await button.click();
    const sheet = page.getByRole("dialog", { name: "Imported from Stripe" });
    await expect(sheet).toContainText("12 new clients added");
    await expect(sheet).toContainText("3 existing clients linked");
    await expect(sheet).toContainText("1 plan updated");
    await expect(sheet).toContainText("2 customers to review");
    await expect(sheet).toContainText("No email in Stripe");
    expect(synced).toBe(1);
    if (process.env.STRIPE_IMPORT_CAPTURE === "1") {
      const dir = "docs/screenshots/stripe-client-import";
      await page.screenshot({ path: `${dir}/summary-${width}.png` });
      await sheet.getByRole("button", { name: "Done" }).click();
      await page.screenshot({ path: `${dir}/clients-${width}.png` });
    }
  });

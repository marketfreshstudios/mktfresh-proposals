import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";
import { ItemSchema } from "../src/lib/model";

const capture = process.env.VARIABLE_PRICE_CAPTURE === "1";
const shots = "docs/screenshots/variable-price";

test("a product can be priced per proposal, with its amount as the lowest price", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page);
  const catalog = await f.repo.entities<any>("pricing_items");
  const product = catalog.find(
    (i: any) => i.active && !i.legacy && !i.stripe_lookup_key && !i.sublines,
  );
  test.skip(!product, "fixture has no custom one-time product");
  await page.route("**/api/pricing_items", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const saved = ItemSchema.parse(route.request().postDataJSON());
    await f.repo.put("pricing_items", saved as any);
    await route.fulfill({ status: 201, json: saved });
  });
  await page.goto("/studio/products");
  const table = page.locator(".product-table");
  const add = page.getByRole("button", {
    name: "Add one-time product",
    exact: true,
  });
  // The add button sits a normal gap below the table.
  const [t, a] = await Promise.all([table.boundingBox(), add.boundingBox()]);
  expect(a!.y - (t!.y + t!.height)).toBeGreaterThanOrEqual(20);

  await page.locator(".catalog-row", { hasText: product.name }).first().click();
  const detail = page.getByRole("complementary", { name: "Product details" });
  await expect(
    detail
      .getByRole("button", { name: "Close product details" })
      .locator("svg"),
  ).toHaveClass(/lucide-x/);
  await detail.getByText("Price varies by proposal").click();
  await expect(detail.getByText("Lowest price", { exact: true })).toBeVisible();
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/product-detail-1440.png` });
  }
  await detail.getByRole("button", { name: /^Save/ }).click();
  await expect
    .poll(
      async () =>
        (await f.repo.entities<any>("pricing_items")).find(
          (i: any) => i.id === product.id,
        )?.variable_price,
    )
    .toBe(true);
  await expect(
    page.locator(".catalog-row", { hasText: product.name }).first(),
  ).toContainText("From ");
  if (capture) await page.screenshot({ path: `${shots}/products-1440.png` });
});

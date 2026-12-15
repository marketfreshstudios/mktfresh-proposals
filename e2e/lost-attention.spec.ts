import { expect, test, type APIRequestContext } from "@playwright/test";
import { setup } from "../tests/helpers";
import type { Proposal } from "../src/lib/model";
const staff = { Authorization: "Bearer e2e-staff-secret-only" };
const client = { Origin: "http://127.0.0.1:3100" };
async function sent(request: APIRequestContext, title: string) {
  const { settings } = await setup();
  const uid = () => crypto.randomUUID();
  const clientId = uid(),
    template = uid(),
    item = uid(),
    scope = uid();
  for (const [path, data] of [
    ["workspace_settings", settings],
    [
      "clients",
      {
        id: clientId,
        company: "Northwind Dental",
        first_name: "Maria",
        last_name: "Lopez",
        email: `maria-${clientId}@example.test`,
      },
    ],
    [
      "pricing_items",
      {
        id: item,
        sku: `s-${item}`,
        name: "Website redesign",
        amount: 850000,
        interval: "one_time",
        qbo_item_ref: "mock",
      },
    ],
    [
      "templates",
      {
        id: template,
        name: `T ${title}`,
        active: true,
        content: [
          { id: scope, type: "heading", text: "Scope", level: 1 },
          { id: uid(), type: "paragraph", text: "A new site with booking." },
          { id: uid(), type: "pricing_table" },
          { id: uid(), type: "signature_block", role: "client" },
          { id: uid(), type: "signature_block", role: "company" },
        ],
        default_quote: [
          { pricing_item_id: item, qty: 1, optional: false, selected: true },
        ],
      },
    ],
  ] as const)
    expect(
      (await request.post(`/api/${path}`, { headers: staff, data })).ok(),
    ).toBe(true);
  const p: Proposal = await (
    await request.post("/api/proposals", {
      headers: staff,
      data: { client_id: clientId, template_id: template, title },
    })
  ).json();
  const r = await request.post(`/api/proposals/${p.id}/send`, {
    headers: staff,
    data: {
      revision: p.revision,
      delivery_method: "manual",
      pagination: {
        format: 1,
        pages: 2,
        starts: [
          {
            page: 2,
            block: scope,
            marker: p.content[0].id,
            explicit: true,
            offset: 0,
          },
        ],
      },
    },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as Proposal;
}
// Owner 9 Dec: Active (the default) leaves out lost proposals; Home lists a
// lost proposal with the client's reason, and every attention item can be
// dismissed (with Undo) per person.
test("lost proposals leave Active, show on Home with the reason, and attention items dismiss", async ({
  page,
  request,
}) => {
  const p = await sent(
    request,
    `Booking site ${crypto.randomUUID().slice(0, 6)}`,
  );
  const d = await request.post(`/api/public/${p.token}/decline`, {
    headers: client,
    data: { reasons: ["price", "timing"], note: "Wait until the spring." },
  });
  expect(d.ok(), await d.text()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/proposals");
  const tabs = page.getByRole("tablist", { name: "Proposal views" });
  await expect(tabs.getByRole("tab").first()).toHaveText(/^Active \d+$/);
  await expect(tabs.getByRole("tab", { name: /^Active/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText(p.title)).toHaveCount(0);
  await tabs.getByRole("tab", { name: /^All/ }).click();
  await expect(page).toHaveURL(/\?view=all$/);
  await expect(page.getByText(p.title).first()).toBeVisible();

  await page.goto(`/proposals/${p.id}?view=record`);
  const reason = page.locator(".record-lost-reason");
  await expect(reason.locator(".t-eyebrow")).toHaveText(
    /^Why Maria said no \| /,
  );
  await expect(reason.locator(".record-lost-tags li")).toHaveText([
    "The price is more than we planned",
    "The timing isn't right",
  ]);
  await expect(reason.locator("blockquote")).toHaveText(
    "“Wait until the spring.”",
  );

  await page.goto("/");
  await page
    .getByRole("tablist", { name: "Needs your attention" })
    .getByRole("tab", { name: /^Lost/ })
    .click();
  const row = page.locator('.home-attention-row[data-kind="lost"]', {
    hasText: p.title,
  });
  await expect(row).toBeVisible();
  await expect(row.locator(".attention-chip")).toHaveText("Lost");
  await expect(row).toContainText(
    "The price is more than we planned; The timing isn't right.",
  );
  await expect(row).toContainText("Wait until the spring.");
  await row.getByRole("button", { name: /^Dismiss Lost/ }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /^Dismiss Lost/ }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Dismissed");
  await page.reload();
  await page
    .getByRole("tablist", { name: "Needs your attention" })
    .getByRole("tab", { name: /^Lost/ })
    .click();
  await expect(page.locator(".home-attention-list")).toBeVisible();
  await expect(row).toHaveCount(0);
});

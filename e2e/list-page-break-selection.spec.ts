import { expect, test } from "@playwright/test";
import { setup } from "../tests/helpers";
const staff = { Authorization: "Bearer e2e-staff-secret-only" };
// Owner 10 Dec: in a bulleted list that continues on the next page, drag
// selection above the break kept collapsing because the page gap was cleared
// and re-added on every layout pass, rebuilding the list item each time.
test("text in a list that runs onto the next page can be drag-selected", async ({
  page,
  request,
}) => {
  const { settings } = await setup();
  const uid = () => crypto.randomUUID();
  const template = uid(),
    item = uid(),
    clientId = uid();
  const long = Array.from(
    { length: 40 },
    (_, i) => `Sentence ${i + 1} explains the work in plain words.`,
  ).join(" ");
  const items = Array.from({ length: 24 }, (_, i) => ({
    type: "listItem",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: `Item ${i + 1} covers the redesign work with extra words to wrap the line.`,
          },
        ],
      },
    ],
  }));
  for (const [path, data] of [
    ["workspace_settings", settings],
    [
      "clients",
      {
        id: clientId,
        company: "Northwind Dental",
        first_name: "Maria",
        last_name: "Lopez",
        email: `m-${clientId}@example.test`,
      },
    ],
    [
      "pricing_items",
      {
        id: item,
        sku: `s-${item}`,
        name: "Website",
        amount: 850000,
        interval: "one_time",
        qbo_item_ref: "mock",
      },
    ],
    [
      "templates",
      {
        id: template,
        name: `T ${template}`,
        active: true,
        content: [
          { id: uid(), type: "heading", text: "Scope", level: 1 },
          { id: uid(), type: "paragraph", text: long },
          {
            id: uid(),
            type: "paragraph",
            text: "",
            content: {
              type: "doc",
              content: [{ type: "bulletList", content: items }],
            },
          },
          { id: uid(), type: "pricing_table" },
          { id: uid(), type: "signature_block", role: "client" },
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
  const p = await (
    await request.post("/api/proposals", {
      headers: staff,
      data: { client_id: clientId, template_id: template, title: "Split list" },
    })
  ).json();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/proposals/${p.id}`);
  await page
    .locator('.editor-page-sheets[data-layout-settled="true"]')
    .waitFor({ timeout: 30_000 });
  const list = page.locator(".tiptap", { hasText: "Item 24" });
  const moved = list.locator("li[data-layout-space]");
  await expect(moved).toHaveCount(1);
  const index = await moved.evaluate((li) =>
    Array.from(li.parentElement!.children).indexOf(li),
  );
  expect(index).toBeGreaterThan(2);
  for (const target of [
    list.locator("li").nth(index - 2),
    list.locator("li").nth(index + 1),
  ]) {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await page.mouse.click(box.x + 40, box.y + 8);
    await page.mouse.move(box.x + 60, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 220, box.y + 8, { steps: 10 });
    await page.mouse.up();
    const selected = await page.evaluate(() => getSelection()!.toString());
    expect(selected.length).toBeGreaterThan(5);
    expect(selected).not.toContain("Item");
  }
  // The item after the break still starts on the next page.
  await expect(moved).toHaveCount(1);
});

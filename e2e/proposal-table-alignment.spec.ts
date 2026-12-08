import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";

// Owner, 8 Dec: columns must line up from row to row, whatever each row holds.
for (const width of [1600, 1440, 1400, 1300, 1180, 1100])
  test(`proposal table columns line up at ${width}px`, async ({
    page,
  }, info) => {
    const f = await editorFixture(page, false, {});
    const base = f.draft;
    const day = (d: string) => `2026-${d}T15:00:00.000Z`;
    const rows = [
      {
        status: "sent",
        sent_at: day("12-07"),
        updated_at: day("12-07"),
        client: { ...base.client, company: "The Landlord Law Firm" },
        title: "LandlordClass.com",
      },
      {
        status: "viewed",
        first_viewed_at: day("11-30"),
        view_count: 1,
        updated_at: day("11-30"),
        client: { ...base.client, company: "Bennet Onsite" },
        title: "Logo design and website for Bennet Onsite",
      },
      {
        status: "viewed",
        first_viewed_at: day("12-02"),
        view_count: 4,
        updated_at: day("12-02"),
        client: { ...base.client, company: "Coburn Partners" },
        title: "Boulder Search Visibility Program",
      },
      {
        status: "draft",
        updated_at: day("12-01"),
        client: { ...base.client, company: "Luma Coffee" },
        title: "A Shopify store for Luma Coffee",
        ai_unreviewed: true,
      },
    ].map((r, i) => ({
      ...structuredClone(base),
      ...r,
      id: `${base.id.slice(0, -1)}${i}`,
    }));
    await page.route("**/api/proposals?*", (route) =>
      route.fulfill({ json: { items: rows, total: rows.length } }),
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/proposals");
    const list = page.locator(".proposal-row");
    await expect(list).toHaveCount(rows.length);
    // Give the first owner a photo, which used to lift the name.
    await page
      .locator(".proposal-row .staff-person-avatar")
      .first()
      .evaluate((el) => {
        el.removeAttribute("data-initials");
        const img = document.createElement("img");
        img.src =
          "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24'><rect width='24' height='24' fill='%23888'/></svg>";
        el.append(img);
      });
    await page.screenshot({
      path: info.outputPath(`proposal-table-${width}.png`),
    });
    const layout = await page.evaluate(() => {
      const row = (el: Element) =>
        [...el.children]
          .filter((c) => !c.matches(".proposal-row-link, .sr-only"))
          .map((c) => Math.round(c.getBoundingClientRect().left));
      const head = document.querySelector(".proposal-row-head")!;
      const bodies = [...document.querySelectorAll(".proposal-row")];
      const centers = bodies.map((r) => {
        const box = r.getBoundingClientRect(),
          name = r.querySelector(".staff-person-name")?.getBoundingClientRect(),
          amount = r
            .querySelector("[data-label='One-time']")
            ?.getBoundingClientRect();
        return {
          name: name ? Math.round(name.top + name.height / 2 - box.top) : null,
          amount: amount
            ? Math.round(amount.top + amount.height / 2 - box.top)
            : null,
        };
      });
      return { head: row(head), rows: bodies.map(row), centers };
    });
    for (const r of layout.rows) expect(r).toEqual(layout.rows[0]);
    expect(layout.rows[0].length).toBe(layout.head.length);
    expect(layout.rows[0]).toEqual(layout.head);
    // Owner names sit at the same height whether the avatar is a photo or initials.
    const offsets = layout.centers
      .filter((c) => c.name !== null && c.amount !== null)
      .map((c) => Math.abs(c.name! - c.amount!));
    for (const o of offsets) expect(o).toBeLessThanOrEqual(2);
    // Header labels never run into each other.
    const heads = await page
      .locator(".proposal-row-head > *")
      .evaluateAll((els) =>
        els.map((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          const t = r.getBoundingClientRect(),
            b = el.getBoundingClientRect();
          return { text: el.textContent, over: Math.round(t.right - b.right) };
        }),
      );
    for (const h of heads) expect(h.over, h.text ?? "").toBeLessThanOrEqual(0);
    // A visible owner name is never cut off.
    const clipped = await page
      .locator(".proposal-row .staff-person-name")
      .evaluateAll((els) =>
        els
          .filter((el) => el.getBoundingClientRect().width > 1)
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent),
      );
    expect(clipped).toEqual([]);
  });

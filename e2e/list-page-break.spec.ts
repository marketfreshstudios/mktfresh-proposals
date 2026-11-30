import { test, expect } from "@playwright/test";
import { editorFixture } from "./editor-fixture";
import type { Block } from "../src/lib/model";

const id = () => crypto.randomUUID();
const text = (t: string) => ({ type: "text", text: t });
const para = (t: string): Block =>
  ({
    id: id(),
    type: "paragraph",
    content: {
      type: "doc",
      content: [{ type: "paragraph", content: [text(t)] }],
    },
  }) as Block;
const list = (kind: "bulletList" | "orderedList", items: string[]): Block =>
  ({
    id: id(),
    type: "paragraph",
    content: {
      type: "doc",
      content: [
        {
          type: kind,
          content: items.map((t) => ({
            type: "listItem",
            content: [{ type: "paragraph", content: [text(t)] }],
          })),
        },
      ],
    },
  }) as Block;
const long =
  "A longer sentence about the plan that wraps over several lines so the page fills up the way a real proposal does. ";

test("a long list that reaches the bottom of a page continues on the next page instead of moving whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const items = Array.from(
    { length: 7 },
    (_, n) => `Goal ${n + 1}. ${long.repeat(2)}`,
  );
  const f = await editorFixture(page, false, {
    content: [
      { id: id(), type: "heading", text: "Overview", level: 1 },
      para(long.repeat(4)),
      para(long.repeat(4)),
      para(long.repeat(3)),
      { id: id(), type: "heading", text: "Goals", level: 1 },
      list("bulletList", items),
      { id: id(), type: "heading", text: "Steps", level: 1 },
      list("orderedList", items),
    ] as Block[],
  });
  await page.goto(`/p/${f.draft.id}?preview=1`);
  const sheets = page.locator(".print-sheet");
  await expect(sheets.first()).toBeVisible();
  const goals = sheets.filter({
    has: page.getByRole("heading", { name: "Goals", exact: true }),
  });
  // The heading keeps at least the first item with it, and the list
  // continues on the next page.
  await expect(goals).toContainText("Goal 1.");
  await expect(goals).not.toContainText("Goal 7.");
  // A numbered list keeps counting across the break.
  const numbered = page.locator(".print-sheet ol");
  const starts = await numbered.evaluateAll((lists) =>
    lists.map((l) => (l as HTMLOListElement).start),
  );
  expect(starts).toEqual([1, 2, 3, 4, 5, 6, 7]);
  // Items keep the normal small gap, not a paragraph gap.
  const listItems = page.locator(".print-sheet ol > li");
  const a = await listItems.nth(1).boundingBox(),
    b = await listItems.nth(2).boundingBox();
  if (a && b && b.y > a.y) expect(b.y - (a.y + a.height)).toBeLessThan(12);
});

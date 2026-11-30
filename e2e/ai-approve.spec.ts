import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";

const capture = process.env.AI_APPROVE_CAPTURE === "1";
const shots = "docs/screenshots/ai-approve";

test("every AI-written block shows Approve AI text in the margin without selecting it, and the check fades once approved", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const ai = { source: "assistant" as const, reviewed: false };
  const f = await editorFixture(page, false, {
    content: [
      {
        id: crypto.randomUUID(),
        type: "heading",
        text: "Overview",
        level: 1,
        ai_review: ai,
      },
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        text: "We start with a discovery call and a site plan for every page.",
        ai_review: ai,
      },
      {
        id: crypto.randomUUID(),
        type: "heading",
        text: "Timeline",
        level: 1,
        ai_review: ai,
      },
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        text: "Launch takes about four weeks from the kickoff call.",
        ai_review: ai,
      },
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        text: "Written by a person.",
      },
      { id: crypto.randomUUID(), type: "pricing_table" },
    ],
  });
  await page.goto(`/proposals/${f.draft.id}`);
  const checks = page.locator(
    '.editor-paper .editor-ai-approve[data-state="pending"]',
  );
  // One check per section, beside its first AI-written block.
  await expect(checks).toHaveCount(2);
  // It sits in the page margin, to the right of the text.
  const text = await page
    .locator(".editor-paper .block-frame")
    .nth(2)
    .boundingBox();
  const box = await checks.nth(1).boundingBox();
  expect(box!.x).toBeGreaterThan(text!.x + text!.width);
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/pending-1440.png` });
  }
  await checks
    .nth(1)
    .getByRole("checkbox", { name: "Approve AI text", exact: true })
    .click();
  await expect.poll(() => f.active().content[3].ai_review?.reviewed).toBe(true);
  const approved = page.locator(
    '.editor-paper .editor-ai-approve[data-state="approved"]',
  );
  await expect(approved).toHaveText("Approved");
  if (capture) await page.screenshot({ path: `${shots}/approved-1440.png` });
  await expect(approved).toHaveCount(0);
  await expect(checks).toHaveCount(1);
});

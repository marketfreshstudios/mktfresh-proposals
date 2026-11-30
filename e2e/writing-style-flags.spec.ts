import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { editorFixture } from "./editor-fixture";

test("assistant text with AI-style phrases is flagged in the editor until reviewed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const f = await editorFixture(page, false, {
    content: [
      { id: crypto.randomUUID(), type: "heading", text: "Overview", level: 1 },
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        text: "We'll seamlessly elevate your website — fast.",
        ai_review: {
          source: "assistant",
          reviewed: false,
          style_flags: ["—", "seamlessly", "elevate"],
        },
      },
      {
        id: crypto.randomUUID(),
        type: "paragraph",
        text: "We start in March.",
        ai_review: { source: "assistant", reviewed: false },
      },
      { id: crypto.randomUUID(), type: "pricing_table" },
    ],
  });
  await page.goto(`/proposals/${f.draft.id}`);
  const flags = page.locator(".editor-paper .block-style-flags");
  await expect(flags).toHaveCount(1);
  await expect(flags).toHaveText(
    "Sounds like AI: long dash (—), “seamlessly”, “elevate”",
  );
  if (process.env.WRITING_STYLE_CAPTURE === "1") {
    mkdirSync("docs/screenshots/writing-style", { recursive: true });
    await page.screenshot({
      path: "docs/screenshots/writing-style/editor-flag-1440.png",
    });
  }
});

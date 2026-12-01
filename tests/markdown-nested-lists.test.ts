import { expect, it } from "vitest";
import { markdownBlocks } from "../src/lib/markdown";
import { richMarkdown } from "../src/lib/connector-studio";
import type { RichText } from "../src/lib/model";

const md = `- Services
  - Web design
  - SEO
    1. Audit
    2. Fixes
- Support`;

it("nested Markdown lists become nested editor lists and round-trip", () => {
  const [block] = markdownBlocks(md, []);
  const list = block.content!.content![0] as RichText;
  expect(list.type).toBe("bulletList");
  const services = list.content![0];
  expect(services.content!.map((n) => n.type)).toEqual([
    "paragraph",
    "bulletList",
  ]);
  const seo = services.content![1].content![1];
  expect(seo.content![1].type).toBe("orderedList");
  expect(
    seo.content![1].content!.map((i) => i.content![0].content![0].text),
  ).toEqual(["Audit", "Fixes"]);
  const out = richMarkdown(block.content);
  expect(out).toBe(`- Services
  - Web design
  - SEO
    1. Audit
    2. Fixes
- Support`);
  expect(markdownBlocks(out, [])).toEqual([block]);
});

it("keeps lists from nesting deeper than four levels", () => {
  expect(() =>
    markdownBlocks("- a\n  - b\n    - c\n      - d\n        - e", []),
  ).toThrow("at most 4 levels");
});

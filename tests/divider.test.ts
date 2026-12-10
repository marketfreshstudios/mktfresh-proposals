import { expect, it } from "vitest";
import {
  dividerCss,
  dividerStyle,
  isDivider,
  withDividerStyle,
} from "../src/lib/divider";
import { renderBlocks } from "../src/lib/presentation";
import type { Block } from "../src/lib/model";

const divider: Block = {
  id: "d1",
  type: "paragraph",
  content: { type: "doc", content: [{ type: "horizontalRule" }] },
};

it("a plain divider renders a visible default line", () => {
  expect(isDivider(divider)).toBe(true);
  const html = renderBlocks([divider], { items: [] } as never, {});
  expect(html).toContain('class="divider-line"');
  expect(html).toContain("border-top:1px solid #c9cdc8");
  expect(html).toContain("width:100%");
});

it("line style settings reach the client page and PDF markup", () => {
  const styled = withDividerStyle(divider, {
    thickness: 4,
    line: "dashed",
    color: "#2f6fd6",
    width: 50,
    align: "left",
  });
  const html = renderBlocks([styled], { items: [] } as never, {});
  expect(html).toContain("border-top:4px dashed #2f6fd6");
  expect(html).toContain("width:50%");
  expect(html).toContain("margin-left:0");
  expect(html).toContain("margin-right:auto");
});

it("defaults are not stored and bad values fall back", () => {
  expect(
    withDividerStyle(divider, { thickness: 1, align: "center" }).content,
  ).toEqual({ type: "doc", content: [{ type: "horizontalRule" }] });
  expect(dividerStyle({ thickness: 99, color: "red" })).toMatchObject({
    thickness: 1,
    color: "#c9cdc8",
  });
  expect(dividerCss({ align: "right" })).toMatchObject({
    marginLeft: "auto",
    marginRight: "0",
  });
  expect(
    isDivider({
      ...divider,
      content: {
        type: "doc",
        content: [{ type: "horizontalRule" }, { type: "paragraph" }],
      },
    }),
  ).toBe(false);
});

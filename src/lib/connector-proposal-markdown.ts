import { randomUUID } from "node:crypto";
import { columnRejection, type Columns } from "./columns";
import { duplicateBlock } from "./editor-document";
import { stampSavedBlocks } from "./linked-blocks";
import { markdownBlocks, type MarkdownImages } from "./markdown";
import { check, type Block, type SavedBlock } from "./model";

/**
 * Proposal Markdown from the AI connector can also place saved blocks, keep
 * blocks already in the draft and lay content out in columns:
 *
 *   {{saved_block:<id>}}        a linked copy of a saved block or group
 *   {{block:<id>}}              an existing block of this draft, unchanged
 *   :::columns [50-50|33-67|67-33|33-33-33]
 *   ...first column...
 *   :::column
 *   ...second column...
 *   :::
 *
 * Each directive sits on its own line. Columns hold text, headings, images
 * and saved blocks made of those; they can't be nested.
 */
const savedLine = /^\{\{\s*saved_block:([A-Za-z0-9_-]{1,200})\s*\}\}$/;
const keepLine = /^\{\{\s*block:([A-Za-z0-9_-]{1,200})\s*\}\}$/;
const openLine = /^:::\s*columns(?:\s+(50-50|33-67|67-33|33-33-33))?\s*$/;
const nextLine = /^:::\s*column\s*$/;
const closeLine = /^:::\s*$/;
const fixedTypes = new Set(["pricing_table", "contract", "signature_block"]);

export type ProposalMarkdownContext = {
  allowed: string[];
  images: MarkdownImages;
  width: number;
  saved: SavedBlock[];
  existing?: Block[];
};

export function proposalMarkdownBlocks(
  markdown: string,
  ctx: ProposalMarkdownContext,
): Block[] {
  const lines = markdown.split(/\r?\n/);
  const out: Block[] = [];
  let at = 0;
  const section = (inColumn: boolean): Block[] => {
    const blocks: Block[] = [];
    let text: string[] = [];
    const flush = () => {
      if (text.join("").trim())
        blocks.push(
          ...markdownBlocks(
            text.join("\n"),
            ctx.allowed,
            ctx.images,
            ctx.width,
          ),
        );
      text = [];
    };
    while (at < lines.length) {
      const line = lines[at].trim();
      if (inColumn && (nextLine.test(line) || closeLine.test(line))) break;
      at++;
      const saved = line.match(savedLine);
      const keep = line.match(keepLine);
      const open = line.match(openLine);
      if (saved) {
        flush();
        const row = ctx.saved.find((s) => s.id === saved[1]);
        check(
          row,
          `Saved block not found: ${saved[1]}. Use an id from list_saved_blocks.`,
          404,
        );
        blocks.push(...stampSavedBlocks(row));
      } else if (keep) {
        flush();
        const block = ctx.existing?.find((b) => b.id === keep[1]);
        check(
          block,
          ctx.existing
            ? `Block not found in this draft: ${keep[1]}. Use a block id from get_proposal.`
            : "{{block:…}} keeps a block of an existing draft; use it with update_proposal_draft.",
          404,
        );
        check(
          !fixedTypes.has(block.type),
          "Pricing, terms and signatures are placed automatically; don't list them with {{block:…}}.",
        );
        blocks.push(structuredClone(block));
      } else if (open) {
        flush();
        check(!inColumn, "Columns can't be nested.");
        blocks.push(columnsBlock(open[1] ?? "50-50"));
      } else if (nextLine.test(line) || closeLine.test(line))
        check(false, `"${line}" must follow a ":::columns" line.`);
      else text.push(lines[at - 1]);
    }
    flush();
    return blocks;
  };
  const columnsBlock = (layout: string): Block => {
    const count = layout === "33-33-33" ? 3 : 2;
    const items: Columns["items"] = [];
    for (;;) {
      const content = section(true);
      const rejected = columnRejection(content);
      check(!rejected, rejected ?? "");
      items.push({ id: randomUUID(), content });
      const line = lines[at]?.trim();
      check(
        line !== undefined,
        'Columns must end with a ":::" line on its own.',
      );
      at++;
      if (closeLine.test(line)) break;
      check(
        items.length < count,
        `A ${layout} columns block has ${count} columns; close it with ":::" after the last one.`,
      );
    }
    check(
      items.length === count,
      `A ${layout} columns block needs ${count} columns separated by ":::column".`,
    );
    check(
      items.some((item) => item.content.length),
      "Columns need some content.",
    );
    return {
      id: randomUUID(),
      type: "columns",
      columns: {
        layout: layout as Columns["layout"],
        gap: "m",
        align: "top",
        items,
      },
    };
  };
  out.push(...section(false));
  // Kept blocks keep their ids; anything copied twice gets fresh ones.
  const seen = new Set<string>();
  return out.map((block) => {
    if (block.id && !seen.has(block.id)) {
      seen.add(block.id);
      return block;
    }
    return block.columns
      ? duplicateBlock(block)
      : { ...block, id: randomUUID() };
  });
}

export const usesProposalDirectives = (markdown: string) =>
  markdown
    .split(/\r?\n/)
    .some((line) =>
      [savedLine, keepLine, openLine].some((p) => p.test(line.trim())),
    );

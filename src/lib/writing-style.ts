import { documentBlocks } from "./columns";
import { blockText } from "./editor-document";
import type { Block } from "./model";

export const WRITING_STYLE_LIMIT = 6000;

/** Yeswell's starting point; each workspace can edit it in Studio. */
export const DEFAULT_WRITING_STYLE = `Write like a person at this business talking to one client.
- Use short, plain sentences. Say what we'll do, when, and what the client gets.
- Be specific to this client: their business, their goals, the details they gave us. Cut anything that could be pasted into any proposal.
- Don't open with filler ("In today's digital landscape", "We're excited to", "Thank you for the opportunity"). Start with the point.
- Skip hype words: seamless, elevate, unlock, leverage, robust, cutting-edge, game-changer, tailored, empower, transform, holistic, synergy, journey, delve, navigate, streamline, world-class, next level.
- No long dashes (—). Use a period, a comma or parentheses.
- Don't stack three adjectives or list things in threes by habit.
- Avoid "not just X, but Y", "whether you're X or Y" and rhetorical questions.
- Never invent results, numbers, awards or client quotes. If a fact isn't supplied, leave it out or ask.
- American English spelling.`;

export const effectiveWritingStyle = (style?: string | null) =>
  style?.trim() ? style.trim() : DEFAULT_WRITING_STYLE;

/** Phrases that usually read as AI-written. Matching is case-insensitive. */
const flagged: [RegExp, string][] = [
  [/—/g, "—"],
  ...[
    "seamless",
    "seamlessly",
    "elevate",
    "elevates",
    "unlock",
    "unlocks",
    "leverage",
    "leveraging",
    "robust",
    "cutting-edge",
    "game-changer",
    "game changer",
    "tailored",
    "empower",
    "empowers",
    "transformative",
    "holistic",
    "synergy",
    "delve",
    "streamline",
    "streamlined",
    "world-class",
    "next level",
    "in today's",
    "digital landscape",
    "look no further",
    "rest assured",
    "we're excited to",
    "we are excited to",
    "embark",
    "journey",
    "tapestry",
    "testament to",
    "dive into",
    "whether you're",
    "not just",
  ].map(
    (phrase) =>
      [
        new RegExp(
          `(?<![\\w-])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("'", "['’]")}(?![\\w-])`,
          "gi",
        ),
        phrase,
      ] as [RegExp, string],
  ),
];

export function styleFlags(text: string) {
  const found = new Set<string>();
  for (const [pattern, label] of flagged) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) found.add(label);
  }
  return [...found];
}

/** Marks assistant-written blocks that contain flagged phrases. */
export function flagAssistantStyle(content: Block[]): Block[] {
  const mark = (block: Block): Block => {
    const next: Block = block.columns
      ? {
          ...block,
          columns: {
            ...block.columns,
            items: block.columns.items.map((item) => ({
              ...item,
              content: item.content.map(mark),
            })),
          },
        }
      : block;
    if (!next.ai_review || next.ai_review.reviewed) return next;
    const flags = next.columns ? [] : styleFlags(blockText(next));
    const { style_flags: _old, ...review } = next.ai_review;
    return {
      ...next,
      ai_review: flags.length ? { ...review, style_flags: flags } : review,
    };
  };
  return content.map(mark);
}

export function styleFlagSummary(content: Block[]) {
  return documentBlocks(content)
    .filter((b) => b.ai_review?.style_flags?.length && !b.ai_review.reviewed)
    .map((b) => ({ block_id: b.id, phrases: b.ai_review!.style_flags! }));
}

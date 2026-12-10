import { z } from "zod";
import type { Block, RichText } from "./model";

/** Owner 10 Dec: a divider is a styled line. Its settings live on the
 * horizontalRule node, so older dividers (no settings) keep rendering. */
export const dividerSchema = z
  .object({
    thickness: z.number().int().min(1).max(12).optional(),
    color: z
      .string()
      .regex(/^#[\da-fA-F]{6}$/)
      .optional(),
    width: z.number().int().min(5).max(100).optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    line: z.enum(["solid", "dashed", "dotted"]).optional(),
  })
  .strict();
export type DividerStyle = z.infer<typeof dividerSchema>;

export const dividerDefaults = {
  thickness: 1,
  color: "#c9cdc8",
  width: 100,
  align: "center",
  line: "solid",
} as const satisfies Required<DividerStyle>;

/** The line's settings with defaults filled in. Unknown or bad values fall
 * back to the default so a hand-edited document can't break the page. */
export function dividerStyle(raw?: unknown): Required<DividerStyle> {
  const parsed = dividerSchema.safeParse(
    raw && typeof raw === "object"
      ? Object.fromEntries(
          Object.entries(raw).filter(([, value]) => value != null),
        )
      : {},
  );
  return { ...dividerDefaults, ...(parsed.success ? parsed.data : {}) };
}

/** CSS for the line itself; spacing above and below is the block's style. */
export function dividerCss(raw?: unknown): Record<string, string> {
  const s = dividerStyle(raw);
  return {
    border: "0",
    borderTop: `${s.thickness}px ${s.line} ${s.color}`,
    width: `${s.width}%`,
    height: "0",
    marginTop: "0",
    marginBottom: "0",
    marginLeft: s.align === "left" ? "0" : "auto",
    marginRight: s.align === "right" ? "0" : "auto",
    printColorAdjust: "exact",
  };
}

/** A paragraph block that holds only a line. */
export function isDivider(block?: Block | null) {
  const nodes = block?.type === "paragraph" ? block.content?.content : null;
  return (
    !!nodes?.length && nodes.every((node) => node.type === "horizontalRule")
  );
}

export function dividerAttrs(block: Block): DividerStyle {
  return (block.content?.content?.[0]?.attrs as DividerStyle | undefined) ?? {};
}

export function withDividerStyle(block: Block, style: DividerStyle): Block {
  const clean = Object.fromEntries(
    Object.entries(style).filter(
      ([key, value]) =>
        value !== undefined &&
        value !== dividerDefaults[key as keyof DividerStyle],
    ),
  );
  const rule: RichText = Object.keys(clean).length
    ? { type: "horizontalRule", attrs: clean as RichText["attrs"] }
    : { type: "horizontalRule" };
  return { ...block, content: { type: "doc", content: [rule] } };
}

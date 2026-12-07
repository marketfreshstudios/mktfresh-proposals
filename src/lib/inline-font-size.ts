import { z } from "zod";
/** Quick picks in the Size menu. Any whole size in range can be typed. */
export const INLINE_FONT_SIZES = [
  8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 30, 36, 42, 48, 60, 72, 96,
] as const;
export const MIN_INLINE_FONT_SIZE = 6;
export const MAX_INLINE_FONT_SIZE = 200;
export const INLINE_FONT_SIZE_MESSAGE = `Font size must be a whole number from ${MIN_INLINE_FONT_SIZE} to ${MAX_INLINE_FONT_SIZE} px`;
export function isInlineFontSize(size: unknown): size is number {
  return (
    typeof size === "number" &&
    Number.isInteger(size) &&
    size >= MIN_INLINE_FONT_SIZE &&
    size <= MAX_INLINE_FONT_SIZE
  );
}
export const FontSizeMarkSchema = z
  .object({
    type: z.literal("fontSize"),
    attrs: z
      .object({
        size: z.number().refine(isInlineFontSize, INLINE_FONT_SIZE_MESSAGE),
      })
      .strict(),
  })
  .strict();
export function validateInlineSizes(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(validateInlineSizes);
    return;
  }
  if (!value || typeof value !== "object") return;
  const node = value as Record<string, unknown>;
  if (node.type === "fontSize") FontSizeMarkSchema.parse(node);
  Object.values(node).forEach(validateInlineSizes);
}
export function inlineSizeHtml(value: string, size: unknown) {
  if (!isInlineFontSize(size)) throw new Error(INLINE_FONT_SIZE_MESSAGE);
  return `<span data-inline-size="${size}" style="font-size:min(${size}px,var(--inline-font-max,${size}px));line-height:normal">${value}</span>`;
}

export function hasInlineFontSize(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasInlineFontSize);
  if (!value || typeof value !== "object") return false;
  const node = value as Record<string, unknown>;
  return (
    node.type === "fontSize" || Object.values(node).some(hasInlineFontSize)
  );
}

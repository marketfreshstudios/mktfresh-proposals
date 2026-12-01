/** Why a client declined. The client must pick at least one (owner, 1 Dec). */
export const DECLINE_REASONS = [
  { id: "price", label: "The price is more than we planned" },
  { id: "other_provider", label: "We chose another company" },
  { id: "timing", label: "The timing isn't right" },
  { id: "scope", label: "It doesn't match what we need" },
  { id: "in_house", label: "We'll handle it ourselves" },
  { id: "not_moving_forward", label: "We decided not to do this project" },
  { id: "other", label: "Other" },
] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number]["id"];
export const declineReasonIds = DECLINE_REASONS.map((r) => r.id) as [
  DeclineReason,
  ...DeclineReason[],
];
export function declineReasonLabels(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return DECLINE_REASONS.filter(
    (r) => ids.includes(r.id) && r.id !== "other",
  ).map((r) => r.label);
}
/** One line for staff: the reasons, then the client's own words. */
export function declineSummary(metadata: Record<string, unknown>): string {
  const reasons = declineReasonLabels(metadata.reasons);
  const note = typeof metadata.note === "string" ? metadata.note.trim() : "";
  return [reasons.join("; "), note && `“${note}”`].filter(Boolean).join(". ");
}

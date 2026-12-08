import type { Proposal } from "./model";

// Kept free of server-only imports: the staff app uses these in the browser,
// and editor-publication.ts pulls in Node's crypto.
export function publishedExpiry(p: Proposal) {
  return p.published_state ? p.published_state.valid_until : p.valid_until;
}
export function reminderCycle(p: Proposal) {
  const sent = p.events
    .filter((e) => ["sent", "reopened"].includes(e.type))
    .at(-1);
  return {
    version: Number(sent?.metadata.version ?? p.versions.length),
    at: sent?.created_at ?? p.sent_at!,
  };
}

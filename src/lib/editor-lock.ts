/** Who is editing a proposal, template or saved block right now. A soft lock:
 * the open editor renews it every HEARTBEAT; it lapses after TTL without one. */
export const EDITOR_LOCK_TTL_SECONDS = 75;
export const EDITOR_LOCK_HEARTBEAT_MS = 20_000;
export const EDITOR_DOC_KINDS = [
  "proposal",
  "template",
  "saved_block",
] as const;
export type EditorDocKind = (typeof EDITOR_DOC_KINDS)[number];

export type EditorLock = {
  doc_kind: EditorDocKind;
  doc_id: string;
  session: string;
  user_id: string;
  user_name: string;
  since: string;
  seen_at: string;
  taken_from: string | null;
};

export type EditorLockClaim = {
  kind: EditorDocKind;
  doc_id: string;
  session: string;
  user_id: string;
  user_name: string;
  force: boolean;
};

/** What the editor needs to know about a lock, from the caller's side. */
export type EditorLockView = {
  mine: boolean;
  holder: {
    name: string;
    same_user: boolean;
    since: string;
  } | null;
  taken_from: string | null;
};

export function lockLive(lock: EditorLock | null, now: number) {
  return (
    !!lock && Date.parse(lock.seen_at) >= now - EDITOR_LOCK_TTL_SECONDS * 1000
  );
}

export function lockView(
  lock: EditorLock | null,
  session: string,
  user_id: string,
  now: number,
): EditorLockView {
  if (!lock || !lockLive(lock, now))
    return { mine: false, holder: null, taken_from: null };
  return {
    mine: lock.session === session,
    holder: {
      name: lock.user_name,
      same_user: lock.user_id === user_id,
      since: lock.since,
    },
    taken_from: lock.session === session ? lock.taken_from : null,
  };
}

/** The in-memory rule; the Supabase function claim_editor_lock mirrors it. */
export function claimLock(
  current: EditorLock | null,
  claim: EditorLockClaim,
  now: number,
): EditorLock {
  const at = new Date(now).toISOString();
  const live = lockLive(current, now);
  if (current && current.session === claim.session)
    return { ...current, seen_at: at, user_name: claim.user_name };
  if (current && live && !claim.force) return current;
  return {
    doc_kind: claim.kind,
    doc_id: claim.doc_id,
    session: claim.session,
    user_id: claim.user_id,
    user_name: claim.user_name,
    since: at,
    seen_at: at,
    taken_from: current && live && claim.force ? current.user_name : null,
  };
}

/** "opened just now" | "opened 3 min ago" | "opened 2 hr ago" */
export function openedLabel(since: string, now: number) {
  const minutes = Math.floor((now - Date.parse(since)) / 60_000);
  if (minutes < 1) return "opened just now";
  if (minutes < 60) return `opened ${minutes} min ago`;
  return `opened ${Math.floor(minutes / 60)} hr ago`;
}

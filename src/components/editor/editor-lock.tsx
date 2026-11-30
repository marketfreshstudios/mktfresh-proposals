"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  EDITOR_LOCK_HEARTBEAT_MS,
  openedLabel,
  type EditorDocKind,
  type EditorLockView,
} from "@/lib/editor-lock";
import { EditorButton } from "./editor-button";
import { EditorNotice } from "./editor-notice";

export type EditorLockStatus =
  "checking" | "mine" | "held" | "taken" | "free" | "offline";
export type LockResponse = EditorLockView & {
  revision?: number;
  changed_by?: {
    name: string | null;
    ai: boolean;
    session: string | null;
  } | null;
};

function newSession() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** One id per tab and document. It survives a reload (so a take over that
 * reloads keeps the lock) but a second tab gets its own. */
export function editorSessionFor(kind: EditorDocKind, id: string) {
  const key = `yeswell-editor-session:${kind}:${id}`;
  try {
    const known = sessionStorage.getItem(key);
    if (known && /^[A-Za-z0-9-]{8,64}$/.test(known)) return known;
    const next = newSession();
    sessionStorage.setItem(key, next);
    return next;
  } catch {
    return newSession();
  }
}

async function lockRequest(
  kind: EditorDocKind,
  id: string,
  session: string,
  mode: "claim" | "peek" | "force",
): Promise<LockResponse> {
  const base = `/api/editor-lock/${kind}/${encodeURIComponent(id)}`;
  const response =
    mode === "peek"
      ? await fetch(`${base}?session=${encodeURIComponent(session)}`)
      : await fetch(base, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session, force: mode === "force" }),
        });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

/**
 * Soft editing lock. The first editor to open a document holds it and renews
 * it every 20 seconds; anyone else sees who is editing and can take over.
 * A lost lock never blocks reading. If the lock service fails, editing stays
 * open (the revision check on save still prevents overwrites).
 */
export function useEditorLock(
  kind: EditorDocKind,
  id: string | null | undefined,
  options: {
    enabled?: boolean;
    session?: string;
    onResponse?: (response: LockResponse) => void;
  } = {},
) {
  const enabled = options.enabled !== false && !!id;
  const [status, setStatus] = useState<EditorLockStatus>(
    enabled ? "checking" : "mine",
  );
  const [view, setView] = useState<LockResponse | null>(null);
  const [viewOnly, setViewOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const statusRef = useRef(status);
  statusRef.current = status;
  const onResponse = useRef(options.onResponse);
  onResponse.current = options.onResponse;
  const sessionRef = useRef<string>("");
  const docRef = useRef("");
  if (enabled && id && docRef.current !== `${kind}:${id}`) {
    docRef.current = `${kind}:${id}`;
    sessionRef.current =
      options.session ??
      (typeof window === "undefined" ? "" : editorSessionFor(kind, id));
  }

  const apply = useCallback((response: LockResponse, claimed: boolean) => {
    // An answer we can't read never locks anyone out.
    if (
      !response ||
      typeof response.mine !== "boolean" ||
      (claimed && !response.mine && !response.holder)
    ) {
      setStatus("offline");
      return;
    }
    setView(response);
    onResponse.current?.(response);
    const was = statusRef.current;
    if (response.mine) setStatus("mine");
    else if (!claimed && !response.holder)
      setStatus(was === "checking" ? "mine" : "free");
    else
      setStatus(was === "mine" ? "taken" : was === "taken" ? "taken" : "held");
  }, []);

  const beat = useCallback(async () => {
    if (!enabled || !id || !sessionRef.current) return;
    const current = statusRef.current;
    if (current === "free") return;
    // Holders renew; everyone else only looks, so nobody takes the lock
    // silently while looking at content that may be out of date.
    const claim = current === "mine" || current === "checking";
    try {
      apply(
        await lockRequest(
          kind,
          id,
          sessionRef.current,
          claim ? "claim" : "peek",
        ),
        claim,
      );
    } catch {
      // Never lock someone out because the lock service is unreachable.
      if (statusRef.current === "checking") setStatus("offline");
    }
  }, [apply, enabled, id, kind]);

  useEffect(() => {
    if (!enabled) {
      statusRef.current = "mine";
      setStatus("mine");
      return;
    }
    // A different document starts over.
    statusRef.current = "checking";
    setStatus("checking");
    setView(null);
    setViewOnly(false);
    void beat();
    const timer = window.setInterval(
      () => void beat(),
      EDITOR_LOCK_HEARTBEAT_MS,
    );
    const wake = () => {
      if (document.visibilityState === "visible") void beat();
    };
    const release = () => {
      if (statusRef.current !== "mine" || !id) return;
      void fetch(`/api/editor-lock/${kind}/${encodeURIComponent(id)}/release`, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session: sessionRef.current }),
      }).catch(() => {});
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("pagehide", release);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [beat, enabled, id, kind]);

  const takeOver = useCallback(async () => {
    if (!id) return;
    setBusy(true);
    try {
      const response = await lockRequest(kind, id, sessionRef.current, "force");
      if (response.mine) {
        // Load the latest saved version before editing. The status stays as
        // it was, so leaving this page does not release the new lock.
        window.location.reload();
        return;
      }
      apply(response, true);
    } catch {
      setStatus("offline");
    } finally {
      setBusy(false);
    }
  }, [apply, id, kind]);

  /** A save was refused because someone took over. */
  const lost = useCallback(() => {
    setStatus("taken");
    void beat();
  }, [beat]);

  return {
    status,
    view,
    viewOnly,
    setViewOnly,
    busy,
    takeOver,
    lost,
    session: sessionRef.current,
    sessionRef,
    /** True while this tab may not edit. */
    blocked: status === "held" || status === "taken" || status === "free",
  };
}

const NOUN: Record<EditorDocKind, string> = {
  proposal: "proposal",
  template: "template",
  saved_block: "saved block",
};

export function EditorLockNotice({
  kind,
  lock,
}: {
  kind: EditorDocKind;
  lock: ReturnType<typeof useEditorLock>;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const noun = NOUN[kind];
  const holder = lock.view?.holder;
  const takeOver = (primary: boolean, label = "Take over editing") => (
    <EditorButton
      variant={primary ? "primary" : "outline"}
      onClick={() => void lock.takeOver()}
      disabled={lock.busy}
      aria-busy={lock.busy || undefined}
      className="editor-lock-take-over"
    >
      {label}
    </EditorButton>
  );
  if (lock.status === "free")
    return (
      <EditorNotice kind="lock">
        <span>
          {holder?.name ?? "The other editor"} closed this {noun}.
        </span>
        <EditorButton
          variant="primary"
          onClick={() => window.location.reload()}
        >
          Reload to edit
        </EditorButton>
      </EditorNotice>
    );
  if (lock.status === "taken")
    return (
      <EditorNotice kind="lock">
        <span>
          {holder?.same_user
            ? `You're now editing this ${noun} in another tab.`
            : `${holder?.name ?? "Someone"} took over editing.`}{" "}
          Everything you saved is kept.
        </span>
        {takeOver(false)}
      </EditorNotice>
    );
  if (lock.status !== "held" || !holder) return null;
  const who = holder.same_user
    ? `You have this ${noun} open in another tab`
    : `${holder.name} is editing this ${noun}`;
  if (lock.viewOnly)
    return (
      <EditorNotice kind="lock">
        <span>
          View only. {who} ({openedLabel(holder.since, now)}).
        </span>
        {takeOver(false, holder.same_user ? "Edit here" : "Take over editing")}
      </EditorNotice>
    );
  return (
    <EditorNotice kind="lock">
      <span>
        {who} ({openedLabel(holder.since, now)}).
      </span>
      {takeOver(true, holder.same_user ? "Edit here" : "Take over editing")}
      <EditorButton onClick={() => lock.setViewOnly(true)}>
        View only
      </EditorButton>
    </EditorNotice>
  );
}

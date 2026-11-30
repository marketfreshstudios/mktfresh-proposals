"use client";
import type { ReactNode } from "react";
export function EditorNotice({
  kind,
  children,
}: {
  kind: "recovered" | "stale" | "error" | "lock";
  children: ReactNode;
}) {
  return (
    <div
      className={`editor-notice editor-notice-${kind}`}
      role={kind === "recovered" || kind === "lock" ? "status" : "alert"}
    >
      {children}
    </div>
  );
}

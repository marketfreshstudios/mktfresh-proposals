"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../ui";
import { Check } from "lucide-react";
import { ToastSurface } from "../block-controls";
export function GutterInsert({
  onAdd,
  dragHandle,
  layout = "gutter",
}: {
  onAdd?: (edge: "above" | "below", anchor: HTMLElement) => void;
  dragHandle?: ReactNode;
  layout?: "gutter" | "edges" | "bar";
}) {
  return (
    <div
      data-editor-chrome
      className={
        layout === "bar"
          ? "editor-insert-bar"
          : `editor-gutter rich-toolbar editor-insert-${layout}`
      }
    >
      {onAdd && (
        <button
          type="button"
          className={`editor-gutter-add${layout === "gutter" ? " round-icon" : ""}`}
          aria-label="Add a block above"
          title="Add a block above"
          data-insert-edge="above"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => onAdd("above", e.currentTarget)}
        >
          {layout === "bar" ? (
            "Add a block above"
          ) : layout === "edges" ? (
            "Add above"
          ) : (
            <Icon name="plus" />
          )}
        </button>
      )}
      {layout === "gutter" && dragHandle}
      {onAdd && (
        <button
          type="button"
          className={`editor-gutter-add${layout === "gutter" ? " round-icon" : ""}`}
          aria-label="Add a block below"
          title="Add a block below"
          data-insert-edge="below"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => onAdd("below", e.currentTarget)}
        >
          {layout === "bar" ? (
            "Add a block below"
          ) : layout === "edges" ? (
            "Add below"
          ) : (
            <Icon name="plus" />
          )}
        </button>
      )}
    </div>
  );
}
/** Desktop: an always-visible "Approve AI text" checkbox in the page margin
 * beside each AI-written block. It fades out once approved. Phone: a round
 * check on the selected block's corner. */
export function AiReviewCheck({
  busy,
  pending,
  selected,
  onReviewed,
  onUndo,
  layout = "side",
}: {
  busy: boolean;
  pending: boolean;
  selected: boolean;
  onReviewed: () => void;
  onUndo?: () => void;
  layout?: "side" | "corner";
}) {
  const [toast, setToast] = useState(false),
    [requested, setRequested] = useState(false),
    [fading, setFading] = useState(false);
  useEffect(() => {
    if (requested && !pending) {
      setRequested(false);
      setToast(true);
      if (layout === "side") setFading(true);
    }
  }, [requested, pending, layout]);
  useEffect(() => {
    if (!busy && requested && pending) setRequested(false);
  }, [busy, requested, pending]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (!fading) return;
    const timer = setTimeout(() => setFading(false), 1600);
    return () => clearTimeout(timer);
  }, [fading]);
  const side = layout === "side";
  return (
    <>
      {side && (pending || fading) && (
        <label
          data-editor-chrome
          className="editor-ai-approve"
          data-state={pending ? "pending" : "approved"}
          onMouseDown={(e) => e.preventDefault()}
          // Approving is not editing: keep the block unselected.
          onClick={(e) => e.stopPropagation()}
          onFocus={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            aria-label="Approve AI text"
            checked={!pending || requested}
            disabled={busy || !pending}
            aria-busy={(busy && requested) || undefined}
            onChange={() => {
              if (!pending) return;
              setRequested(true);
              onReviewed();
            }}
          />
          {pending ? (
            <span>
              Approve
              <br />
              AI text
            </span>
          ) : (
            <span>Approved</span>
          )}
        </label>
      )}
      {!side && pending && selected && (
        <button
          type="button"
          data-editor-chrome
          className={`editor-ai-check rich-toolbar editor-ai-${layout}`}
          title="Approve AI text"
          aria-label="Approve this AI-written block"
          disabled={busy}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setRequested(true);
            onReviewed();
          }}
        >
          <Check size={16} aria-hidden="true" />
        </button>
      )}
      {toast && (
        <ToastSurface
          className="editor-review-toast"
          onDismiss={() => setToast(false)}
        >
          AI text approved
          {onUndo && (
            <>
              {" "}
              |{" "}
              <button
                onClick={() => {
                  onUndo();
                  setToast(false);
                }}
              >
                Undo
              </button>
            </>
          )}
        </ToastSurface>
      )}
    </>
  );
}

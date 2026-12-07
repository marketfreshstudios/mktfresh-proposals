"use client";
import { YeswellBrand } from "../yeswell-brand";
import { ChevronLeft, Ellipsis, X } from "lucide-react";
import { useRef, useState } from "react";
import { ToolbarPopover } from "../toolbar-popover";
import { useHistoryStatus } from "../editor-history";
export function PhoneEditorHeader({
  title,
  className = "",
  status,
  editingTitle,
  aiPending,
  locked,
  onBack,
  backLabel = "Proposals",
  onDone,
  onNextAi,
  onPreviewPdf,
  onPreviewClient,
  onSections,
  primaryLabel,
  onPrimary,
  onReassign,
  onChangeClient,
  onEditClient,
  onReplaceBlock,
}: {
  title: string;
  className?: string;
  status: string;
  editingTitle?: string;
  aiPending: number;
  locked: boolean;
  onBack(): void;
  backLabel?: string;
  onDone?(): void;
  onNextAi?(): void;
  onPreviewPdf?(): void;
  onPreviewClient?(): void;
  onSections?(): void;
  primaryLabel?: string;
  onPrimary?(): void;
  onReassign?(): void;
  onChangeClient?(): void;
  onEditClient?(): void;
  onReplaceBlock?(): void;
}) {
  const [open, setOpen] = useState(false),
    trigger = useRef<HTMLButtonElement>(null);
  const history = useHistoryStatus();
  return (
    <header
      data-editor-chrome
      className={`editor-phone-header editor-document-header button-on-ink ${className}`}
      data-editing={!!editingTitle}
    >
      <button
        type="button"
        className="phone-header-back"
        aria-label={
          editingTitle
            ? "Done editing section"
            : `Back to ${backLabel.toLowerCase()}`
        }
        title={editingTitle ? "Done" : `Back to ${backLabel.toLowerCase()}`}
        onClick={editingTitle ? onDone : onBack}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      {!editingTitle && <YeswellBrand mark reversed />}
      <div className="phone-header-title">
        <h1 className="editor-page-heading" title={editingTitle ?? title}>
          {editingTitle ?? title}
        </h1>
        {!editingTitle && <small role="status">{status}</small>}
      </div>
      {!editingTitle && aiPending > 0 && (
        <button
          className="editor-ai-pill"
          type="button"
          disabled={locked}
          onClick={onNextAi}
          aria-label={`${aiPending} to review`}
        >
          {aiPending} to review
        </button>
      )}
      <button
        type="button"
        ref={trigger}
        className="phone-header-more round-icon"
        aria-label="More editor actions"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      {editingTitle && (
        <button
          type="button"
          className="phone-header-done round-icon"
          aria-label="Done"
          title="Done"
          onClick={onDone}
        >
          <X size={20} aria-hidden="true" />
        </button>
      )}
      {open && (
        <ToolbarPopover
          trigger={trigger.current}
          className="phone-editor-menu"
          close={() => setOpen(false)}
        >
          <div
            role="menu"
            aria-label="Editor actions"
            onClick={() => setOpen(false)}
          >
            {onReplaceBlock && (
              <button role="menuitem" onClick={onReplaceBlock}>
                Replace with latest block
              </button>
            )}
            {onEditClient && (
              <button type="button" role="menuitem" onClick={onEditClient}>
                Edit client…
              </button>
            )}
            {onChangeClient && (
              <button type="button" role="menuitem" onClick={onChangeClient}>
                Change client…
              </button>
            )}
            {onReassign && (
              <button type="button" role="menuitem" onClick={onReassign}>
                Reassign…
              </button>
            )}
            {primaryLabel && (
              <button type="button" role="menuitem" onClick={onPrimary}>
                {primaryLabel}
              </button>
            )}
            <button type="button" role="menuitem" onClick={onPreviewPdf}>
              Preview PDF
            </button>
            <button type="button" role="menuitem" onClick={onPreviewClient}>
              Preview as client
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={locked || !history.canUndo}
              onClick={() => history.controller?.undo()}
            >
              Undo
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={locked || !history.canRedo}
              onClick={() => history.controller?.redo()}
            >
              Redo
            </button>
            <button type="button" role="menuitem" onClick={onSections}>
              Sections
            </button>
          </div>
        </ToolbarPopover>
      )}
    </header>
  );
}

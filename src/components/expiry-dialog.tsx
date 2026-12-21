"use client";
import { useState } from "react";
import type { Proposal } from "../lib/model";
import { publishedExpiry } from "../lib/published-dates";
import { DialogActions } from "./dialog-actions";
import { Sheet } from "./foundation";
import { Banner, Button, Field, post } from "./ui";
import { ValidityField } from "./validity-field";

/** Proposals whose expiry can change from the overview (owner, 21 Dec). */
export function canChangeExpiry(p: Proposal) {
  return (
    p.source === "native" &&
    !p.archived_at &&
    !p.signers.length &&
    !p.versions.some((v) => v.frozen) &&
    ["draft", "sent", "viewed", "expired"].includes(p.status)
  );
}

export function ExpiryDialog({
  proposal: p,
  timezone,
  onClose,
  onChanged,
}: {
  proposal: Proposal;
  timezone: string;
  onClose(): void;
  onChanged(p: Proposal): void;
}) {
  const current = p.status === "draft" ? p.valid_until : publishedExpiry(p);
  const [value, setValue] = useState<string | null>(current ?? null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const first = p.client.first_name || "your client";
  const note =
    p.status === "expired"
      ? `Choose a later date, or remove the date, to reopen the link for ${first}.`
      : p.status === "draft"
        ? "The link expires on this date once you send it."
        : `${first}’s link changes right away. Other edits you haven’t published stay as they are.`;
  return (
    <Sheet
      title="Change expiry date"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="stack expiry-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            onChanged(
              await post<Proposal>(`/api/proposals/${p.id}/expiry`, {
                revision: p.revision,
                valid_until: value,
              }),
            );
            onClose();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {error && (
          <Banner tone="danger" title="The date wasn’t saved">
            {error}
          </Banner>
        )}
        <p>{note}</p>
        <Field label="Valid until">
          <ValidityField
            timezone={timezone}
            value={value}
            onChange={setValue}
          />
        </Field>
        <DialogActions>
          <Button disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            className="record-primary"
            busy={busy}
            disabled={value === (current ?? null)}
          >
            Save
          </Button>
        </DialogActions>
      </form>
    </Sheet>
  );
}

"use client";
import { useRef, useState } from "react";
import { FileText, Sheet, Upload } from "lucide-react";
import { api, Banner, Button } from "./ui";
import { Select } from "./form-controls";

/** Import past proposals from PDFs, a CSV export, or both. */

type Outcome = "signed" | "declined" | "not_signed" | "unknown";
type Row = {
  key: string;
  include: boolean;
  /** archive: a past proposal kept as its PDF. draft: editable, to send. */
  as: "archive" | "draft";
  title: string;
  company: string;
  first_name: string;
  last_name: string;
  email: string;
  date: string;
  outcome: Outcome;
  signed_at: string;
  proposify_id: string;
  pdf: { sha256: string; name: string } | null;
  source: "pdf" | "csv";
  state:
    | { kind: "ready" }
    | { kind: "duplicate"; id: string }
    | { kind: "imported"; id: string }
    | { kind: "drafted"; id: string }
    | { kind: "error"; message: string };
};
type Pending = {
  name: string;
  state: "uploading" | "reading" | "error";
  message?: string;
};
type CsvPreview = {
  name: string;
  headers: string[];
  rows: string[][];
  mapping: Partial<Record<CsvField, number>>;
};
type CsvField =
  | "proposify_id"
  | "title"
  | "company"
  | "contact"
  | "first_name"
  | "last_name"
  | "email"
  | "date"
  | "status"
  | "signed_at";
const csvFields: [CsvField, string][] = [
  ["title", "Proposal title"],
  ["company", "Company"],
  ["contact", "Contact name"],
  ["first_name", "First name"],
  ["last_name", "Last name"],
  ["email", "Email"],
  ["date", "Date"],
  ["status", "Status"],
  ["signed_at", "Signed date"],
  ["proposify_id", "Original ID"],
];
const outcomes: [Outcome, string][] = [
  ["signed", "Signed"],
  ["declined", "Declined"],
  ["not_signed", "Not signed"],
  ["unknown", "Unknown"],
];
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/\.pdf$/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
function isoDate(text = "") {
  const time = Date.parse(text);
  return text && Number.isFinite(time)
    ? new Date(time).toISOString().slice(0, 10)
    : "";
}
function outcomeFromStatus(status = ""): Outcome {
  const s = status.toLowerCase();
  if (/won|signed|accepted|approved|complete/.test(s)) return "signed";
  if (/lost|declined|rejected/.test(s)) return "declined";
  if (/sent|viewed|draft|open|pending|expired/.test(s)) return "not_signed";
  return "unknown";
}
async function hashFile(file: File) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
const ready = (r: Row, template: string) =>
  r.include &&
  (r.as === "archive" || (!!r.pdf && !!template)) &&
  r.state.kind === "ready" &&
  !!r.title.trim() &&
  !!r.company.trim() &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim());
function problem(r: Row, template: string) {
  if (r.state.kind === "duplicate") return "Already imported";
  if (r.state.kind === "imported") return "Imported";
  if (r.state.kind === "drafted") return "Draft created";
  if (r.state.kind === "error") return r.state.message;
  if (!r.title.trim()) return "Add a title";
  if (!r.company.trim()) return "Add a company";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim()))
    return "Add the client's email";
  if (r.as === "draft" && !r.pdf) return "A new draft needs a PDF";
  if (r.as === "draft" && !template) return "Choose a template for new drafts";
  return "";
}

const importLabel = (n: number) =>
  n === 1 ? "Import 1 proposal" : `Import ${n} proposals`;

export function ProposalImport({
  templates,
}: {
  templates: { id: string; name: string }[];
}) {
  const [rows, setRows] = useState<Row[]>([]),
    [pending, setPending] = useState<Pending[]>([]),
    [csv, setCsv] = useState<CsvPreview | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(""),
    [busyLabel, setBusyLabel] = useState(""),
    [done, setDone] = useState<{
      imported: number;
      drafted: number;
      skipped: number;
    } | null>(null),
    input = useRef<HTMLInputElement>(null),
    [template, setTemplate] = useState(
      templates.length === 1 ? templates[0].id : "",
    ),
    [dragging, setDragging] = useState(false);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function rowsFromCsv(preview: CsvPreview): Row[] {
    const m = preview.mapping,
      cell = (row: string[], field: CsvField) =>
        m[field] === undefined ? "" : (row[m[field]!] ?? "").trim();
    return preview.rows
      .filter((row) => row.some(Boolean))
      .map((row, i) => {
        const contact = cell(row, "contact").split(/\s+/);
        const first = cell(row, "first_name") || contact[0] || "",
          last = cell(row, "last_name") || contact.slice(1).join(" ") || "";
        const status = cell(row, "status");
        const outcome = cell(row, "signed_at")
          ? "signed"
          : outcomeFromStatus(status);
        return {
          key: `csv-${i}`,
          include: true,
          as: "archive" as const,
          title: cell(row, "title"),
          company: cell(row, "company"),
          first_name: first,
          last_name: last,
          email: cell(row, "email"),
          date: isoDate(cell(row, "date")),
          outcome,
          signed_at: isoDate(cell(row, "signed_at")),
          proposify_id: cell(row, "proposify_id").replace(/[^A-Za-z0-9-]/g, ""),
          pdf: null,
          source: "csv" as const,
          state: { kind: "ready" as const },
        };
      });
  }

  /** CSV rows keep their attached PDFs when the mapping changes. */
  function applyCsv(preview: CsvPreview) {
    setCsv(preview);
    setRows((all) => {
      const pdfRows = all.filter((r) => r.source === "pdf");
      const fresh = rowsFromCsv(preview);
      // A PDF joins its CSV row by its original ID or by title.
      const unmatched: Row[] = [];
      for (const pdf of pdfRows) {
        const match = fresh.find(
          (r) =>
            !r.pdf &&
            ((pdf.proposify_id && r.proposify_id === pdf.proposify_id) ||
              (!!r.title && normalize(r.title) === normalize(pdf.title))),
        );
        if (match) {
          match.pdf = pdf.pdf;
          if (pdf.state.kind === "duplicate") match.state = pdf.state;
          if (!match.email) match.email = pdf.email;
        } else unmatched.push(pdf);
      }
      return [...fresh, ...unmatched];
    });
  }

  async function addCsv(file: File) {
    const text = await file.text();
    const preview = await api<Omit<CsvPreview, "name">>("/api/imports/csv", {
      method: "POST",
      body: JSON.stringify({ csv: text }),
    });
    applyCsv({ ...preview, name: file.name });
  }

  async function addPdf(file: File) {
    setPending((all) => [...all, { name: file.name, state: "uploading" }]);
    const mark = (patch: Partial<Pending>) =>
      setPending((all) =>
        all.map((p) => (p.name === file.name ? { ...p, ...patch } : p)),
      );
    try {
      const sha256 = await hashFile(file);
      const target = await api<{
        duplicate_of?: { id: string; title: string };
        upload?: { url: string; method: "PUT" | "POST" } | null;
      }>("/api/imports/upload", {
        method: "POST",
        body: JSON.stringify({ sha256, bytes: file.size }),
      });
      if (target.upload) {
        const sent = await fetch(target.upload.url, {
          method: target.upload.method,
          body: file,
          headers: { "content-type": "application/pdf" },
        });
        if (!sent.ok) throw new Error("The upload didn't finish. Try again.");
      }
      mark({ state: "reading" });
      const info = target.duplicate_of
        ? null
        : await api<{
            guess: Omit<Row, "key" | "include" | "pdf" | "source" | "state"> & {
              client_id: string | null;
            };
          }>("/api/imports/inspect", {
            method: "POST",
            body: JSON.stringify({ sha256, name: file.name }),
          });
      const g = info?.guess;
      const row: Row = {
        key: `pdf-${sha256}`,
        include: !target.duplicate_of,
        // Unsigned PDFs are often new work: start them as drafts.
        as:
          g && g.outcome !== "signed" && g.outcome !== "declined"
            ? "draft"
            : "archive",
        title:
          g?.title ??
          target.duplicate_of?.title ??
          file.name.replace(/\.pdf$/i, ""),
        company: g?.company ?? "",
        first_name: g?.first_name ?? "",
        last_name: g?.last_name ?? "",
        email: g?.email ?? "",
        date: g?.date ?? "",
        outcome: g?.outcome ?? "unknown",
        signed_at: g?.signed_at ?? "",
        proposify_id: g?.proposify_id ?? "",
        pdf: { sha256, name: file.name },
        source: "pdf",
        state: target.duplicate_of
          ? { kind: "duplicate", id: target.duplicate_of.id }
          : { kind: "ready" },
      };
      setPending((all) => all.filter((p) => p.name !== file.name));
      setRows((all) => {
        if (all.some((r) => r.pdf?.sha256 === sha256)) return all;
        // With a CSV loaded, the PDF attaches to its row.
        const match = all.find(
          (r) =>
            r.source === "csv" &&
            !r.pdf &&
            ((row.proposify_id && r.proposify_id === row.proposify_id) ||
              (!!r.title && normalize(r.title) === normalize(row.title))),
        );
        if (match)
          return all.map((r) =>
            r === match
              ? {
                  ...r,
                  pdf: row.pdf,
                  email: r.email || row.email,
                  state: row.state.kind === "duplicate" ? row.state : r.state,
                }
              : r,
          );
        return [...all, row];
      });
    } catch (e) {
      mark({
        state: "error",
        message: e instanceof Error ? e.message : "This PDF couldn't be read",
      });
    }
  }

  async function addFiles(list: FileList | File[]) {
    setError("");
    setDone(null);
    const files = [...list];
    const sheets = files.filter((f) => /\.csv$/i.test(f.name)),
      pdfs = files.filter((f) => /\.pdf$/i.test(f.name)),
      other = files.filter((f) => !/\.(csv|pdf)$/i.test(f.name));
    if (other.length)
      setError(
        `${other.map((f) => f.name).join(", ")} ${other.length === 1 ? "isn't" : "aren't"} a PDF or CSV.`,
      );
    if (sheets.length > 1) setError("Add one CSV at a time.");
    try {
      if (sheets[0]) await addCsv(sheets[0]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The CSV couldn't be read");
    }
    // Two at a time keeps uploads quick without flooding the connection.
    const queue = [...pdfs];
    await Promise.all(
      [0, 1].map(async () => {
        for (let file = queue.shift(); file; file = queue.shift())
          await addPdf(file);
      }),
    );
  }

  async function importRows() {
    const chosen = rows.filter((r) => ready(r, template));
    if (!chosen.length || busy) return;
    setBusyLabel(importLabel(chosen.length));
    setBusy(true);
    setDone(null);
    let imported = 0,
      drafted = 0,
      skipped = 0;
    for (const [i, r] of chosen.entries()) {
      setProgress(`Importing ${i + 1} of ${chosen.length}`);
      try {
        const result = await api<{
          status: "imported" | "drafted" | "skipped";
          proposal_id: string;
        }>("/api/imports/rows", {
          method: "POST",
          body: JSON.stringify({
            title: r.title,
            company: r.company,
            first_name: r.first_name,
            last_name: r.last_name,
            email: r.email.trim(),
            date: r.date,
            outcome: r.outcome,
            signed_at: r.outcome === "signed" ? r.signed_at : "",
            proposify_id: r.proposify_id,
            pdf: r.pdf,
            as: r.as,
            ...(r.as === "draft" ? { template_id: template } : {}),
          }),
        });
        if (result.status === "skipped") skipped++;
        else if (result.status === "drafted") drafted++;
        else imported++;
        update(r.key, {
          state:
            result.status === "skipped"
              ? { kind: "duplicate", id: result.proposal_id }
              : { kind: result.status, id: result.proposal_id },
        });
      } catch (e) {
        update(r.key, {
          state: {
            kind: "error",
            message: e instanceof Error ? e.message : "Import failed",
          },
        });
      }
    }
    setProgress("");
    setBusy(false);
    setDone({ imported, drafted, skipped });
  }

  const readyCount = rows.filter((r) => ready(r, template)).length;
  return (
    <div className="proposal-import stack">
      <section
        className={`import-drop${dragging ? " dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        <Upload size={28} aria-hidden="true" />
        <h2 className="t-card-title">Add PDFs or a CSV export</h2>
        <p className="muted">Drop files here.</p>
        <input
          ref={input}
          type="file"
          accept=".pdf,.csv,application/pdf,text/csv"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Button onClick={() => input.current?.click()} disabled={busy}>
          Choose files
        </Button>
      </section>
      <details className="import-help">
        <summary>Where do I get these files?</summary>
        <div className="stack">
          <p>
            <FileText size={16} aria-hidden="true" /> <strong>PDFs:</strong>{" "}
            download each proposal as a PDF from the tool you used before. For
            signed proposals, include the signature page.
          </p>
          <p>
            <Sheet size={16} aria-hidden="true" /> <strong>CSV:</strong> most
            proposal tools can export a list of proposals. In Proposify, open
            Metrics, then Reporting, and export the report. PDFs alone work too.
          </p>
        </div>
      </details>
      {error && <Banner title={error} tone="danger" />}
      {csv && (
        <section className="import-mapping stack">
          <h2 className="t-card-title">Match the CSV columns</h2>
          <p className="muted">
            {csv.name} | {csv.rows.length} rows. Pick the column for each
            detail. Leave a detail blank if the CSV doesn't have it.
          </p>
          <div className="import-mapping-grid">
            {csvFields.map(([field, label]) => (
              <label key={field} className="field">
                <span>{label}</span>
                <Select
                  value={csv.mapping[field] ?? ""}
                  disabled={busy}
                  onChange={(e) =>
                    applyCsv({
                      ...csv,
                      mapping: {
                        ...csv.mapping,
                        [field]:
                          e.target.value === ""
                            ? undefined
                            : Number(e.target.value),
                      },
                    })
                  }
                >
                  <option value="">Not in this CSV</option>
                  {csv.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
          </div>
        </section>
      )}
      {pending.length > 0 && (
        <ul className="import-pending" role="list">
          {pending.map((p) => (
            <li key={p.name} className={p.state === "error" ? "error" : ""}>
              {p.name}:{" "}
              {p.state === "uploading"
                ? "uploading"
                : p.state === "reading"
                  ? "reading"
                  : p.message}
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <section className="import-review stack">
          <h2 className="t-card-title">Review before importing</h2>
          <p className="muted">
            A past proposal is kept as its PDF. A new draft turns the PDF&apos;s
            text into an editable proposal you can price and send.
          </p>
          {rows.some((r) => r.as === "draft" && r.state.kind === "ready") && (
            <label className="field import-template">
              <span>Template for new drafts</span>
              <Select
                value={template}
                disabled={busy}
                onChange={(e) => setTemplate(e.target.value)}
              >
                <option value="">Choose a template</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <small className="muted">
                Adds its pricing, terms and signatures.
              </small>
            </label>
          )}
          <div className="import-table-scroll">
            <table className="staff-table import-table">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Include</span>
                  </th>
                  <th scope="col">Proposal</th>
                  <th scope="col">Import as</th>
                  <th scope="col">Client</th>
                  <th scope="col">Date</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">PDF</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const locked =
                    busy ||
                    r.state.kind === "imported" ||
                    r.state.kind === "drafted" ||
                    r.state.kind === "duplicate";
                  const note = problem(r, template);
                  const past = r.as === "archive";
                  return (
                    <tr key={r.key} data-state={r.state.kind}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Include ${r.title || "this proposal"}`}
                          checked={r.include && !locked}
                          disabled={locked}
                          onChange={(e) =>
                            update(r.key, { include: e.target.checked })
                          }
                        />
                      </td>
                      <td>
                        <input
                          aria-label="Title"
                          value={r.title}
                          disabled={locked}
                          onChange={(e) =>
                            update(r.key, { title: e.target.value })
                          }
                        />
                        {note && (
                          <small
                            className={
                              r.state.kind === "imported"
                                ? "import-note success"
                                : "import-note"
                            }
                          >
                            {r.state.kind === "drafted" ? (
                              <a href={`/proposals/${r.state.id}`}>{note}</a>
                            ) : r.state.kind === "imported" ||
                              r.state.kind === "duplicate" ? (
                              <a href={`/proposals/${r.state.id}?view=record`}>
                                {note}
                              </a>
                            ) : (
                              note
                            )}
                          </small>
                        )}
                      </td>
                      <td>
                        <Select
                          aria-label="Import as"
                          value={r.as}
                          disabled={locked || !r.pdf}
                          onChange={(e) =>
                            update(r.key, {
                              as: e.target.value as Row["as"],
                            })
                          }
                        >
                          <option value="archive">Past proposal</option>
                          <option value="draft">New draft</option>
                        </Select>
                      </td>
                      <td>
                        <div className="import-client">
                          <input
                            aria-label="Company"
                            placeholder="Company"
                            value={r.company}
                            disabled={locked}
                            onChange={(e) =>
                              update(r.key, { company: e.target.value })
                            }
                          />
                          <span className="import-name">
                            <input
                              aria-label="First name"
                              placeholder="First name"
                              value={r.first_name}
                              disabled={locked}
                              onChange={(e) =>
                                update(r.key, { first_name: e.target.value })
                              }
                            />
                            <input
                              aria-label="Last name"
                              placeholder="Last name"
                              value={r.last_name}
                              disabled={locked}
                              onChange={(e) =>
                                update(r.key, { last_name: e.target.value })
                              }
                            />
                          </span>
                          <input
                            aria-label="Email"
                            type="email"
                            placeholder="Email"
                            value={r.email}
                            disabled={locked}
                            onChange={(e) =>
                              update(r.key, { email: e.target.value })
                            }
                          />
                        </div>
                      </td>
                      <td>
                        <input
                          aria-label="Date"
                          type="date"
                          value={r.date}
                          disabled={locked || !past}
                          onChange={(e) =>
                            update(r.key, { date: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        <div className="import-outcome">
                          <Select
                            aria-label="Outcome"
                            value={r.outcome}
                            disabled={locked || !past}
                            onChange={(e) =>
                              update(r.key, {
                                outcome: e.target.value as Outcome,
                              })
                            }
                          >
                            {outcomes.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </Select>
                          {past && r.outcome === "signed" && (
                            <input
                              aria-label="Signed date"
                              type="date"
                              value={r.signed_at}
                              disabled={locked}
                              onChange={(e) =>
                                update(r.key, { signed_at: e.target.value })
                              }
                            />
                          )}
                        </div>
                      </td>
                      <td className="import-pdf">
                        {r.pdf ? (
                          r.pdf.name
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="import-actions">
            <Button
              variant="primary"
              className="action"
              busy={busy}
              disabled={!readyCount || pending.some((p) => p.state !== "error")}
              onClick={() => void importRows()}
            >
              {busy ? busyLabel : importLabel(readyCount)}
            </Button>
            <p className="muted" role="status">
              {progress ||
                (done
                  ? `${[
                      done.imported && `${done.imported} imported`,
                      done.drafted &&
                        `${done.drafted} ${done.drafted === 1 ? "draft" : "drafts"} created`,
                      done.skipped && `${done.skipped} already imported`,
                    ]
                      .filter(Boolean)
                      .join(" | ")}.`
                  : "")}
              {done && done.imported > 0 && (
                <>
                  {" "}
                  <a href="/proposals?view=imported">See imported proposals</a>
                </>
              )}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}

import { randomUUID } from "node:crypto";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { sha256 } from "./content";
import {
  check,
  ClientSchema,
  type Actor,
  type Client,
  type Proposal,
} from "./model";
import type { Repository } from "./repository";
import { event } from "./service";
import type { Storage } from "./storage";

/** Imports proposals made in Proposify: from their PDFs, a CSV export, or both. */

export const IMPORT_PDF_MAX_BYTES = 50 * 1024 * 1024;
export const importOutcomes = [
  "signed",
  "declined",
  "not_signed",
  "unknown",
] as const;
export type ImportOutcome = (typeof importOutcomes)[number];

export function importPdfPath(workspaceId: string, hash: string) {
  check(/^[0-9a-f]{64}$/.test(hash), "Invalid file");
  return `${workspaceId}/imports/${hash}.pdf`;
}

/** Where the browser sends a PDF. Large files go straight to storage. */
export async function importUploadTarget(
  repo: Repository,
  storage: Storage,
  input: unknown,
) {
  const { sha256: hash, bytes } = z
    .object({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      bytes: z.number().int().positive(),
    })
    .parse(input);
  check(bytes <= IMPORT_PDF_MAX_BYTES, "PDFs must be under 50 MB", 413);
  const path = importPdfPath(repo.workspaceId, hash);
  const duplicate = (await repo.list()).find((p) =>
    p.files.some((f) => f.sha256 === hash),
  );
  if (duplicate)
    return { path, duplicate_of: { id: duplicate.id, title: duplicate.title } };
  const target = storage.uploadTarget
    ? await storage.uploadTarget(path)
    : { url: `/api/imports/file/${hash}`, method: "POST" as const };
  return { path, upload: target };
}

/** Local runs (no signed storage URLs) post the bytes to the app. */
export async function storeImportPdf(
  repo: Repository,
  storage: Storage,
  hash: string,
  bytes: Uint8Array,
) {
  check(bytes.length <= IMPORT_PDF_MAX_BYTES, "PDFs must be under 50 MB", 413);
  checkPdf(bytes);
  check(sha256(bytes) === hash, "The file changed while uploading");
  await storage.put(importPdfPath(repo.workspaceId, hash), bytes);
}

function checkPdf(bytes: Uint8Array) {
  check(
    Buffer.from(bytes.subarray(0, 5)).toString() === "%PDF-",
    "That file isn't a PDF",
  );
}

async function readImportPdf(repo: Repository, storage: Storage, hash: string) {
  let bytes: Uint8Array;
  try {
    bytes = await storage.get(importPdfPath(repo.workspaceId, hash));
  } catch {
    throw new (await import("./model")).AppError(
      404,
      "The PDF didn't finish uploading. Try it again.",
    );
  }
  checkPdf(bytes);
  check(sha256(bytes) === hash, "The uploaded PDF doesn't match");
  return bytes;
}

export async function extractPdfText(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: Uint8Array.from(bytes),
    useSystemFonts: true,
  });
  const document = await task.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const content = await page.getTextContent();
      let line = "",
        lines: string[] = [],
        lastY: number | null = null;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const y = item.transform[5];
        if (lastY !== null && Math.abs(y - lastY) > 2) {
          lines.push(line.trim());
          line = "";
        }
        line += (line && !line.endsWith(" ") ? " " : "") + item.str;
        lastY = y;
      }
      lines.push(line.trim());
      lines = lines.filter(Boolean);
      pages.push(lines.join("\n"));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const datePattern =
  /\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.? \d{1,2},? \d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})\b/;

function isoDate(text: string | undefined) {
  if (!text) return "";
  const time = Date.parse(text.replace(/(\d)(st|nd|rd|th)/, "$1"));
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : "";
}

/** Best guesses from a Proposify PDF. Staff review every field before import. */
export function guessFromPdf(
  pages: string[],
  fileName: string,
  ownEmails: string[],
  clients: Client[],
) {
  const text = pages.join("\n");
  const own = new Set(ownEmails.map((e) => e.toLowerCase()));
  const ownDomains = new Set(
    ownEmails.map((e) => e.toLowerCase().split("@")[1]).filter(Boolean),
  );
  const emails = [
    ...new Set((text.match(emailPattern) ?? []).map((e) => e.toLowerCase())),
  ]
    .filter((e) => !own.has(e) && !ownDomains.has(e.split("@")[1]))
    .filter((e) => !/proposify|noreply|no-reply/.test(e));
  const email = emails[0] ?? "";
  const known =
    (email && clients.find((c) => c.email.toLowerCase() === email)) ||
    clients.find(
      (c) =>
        c.company.length > 2 &&
        text.toLowerCase().includes(c.company.toLowerCase()),
    );
  const labeled = (label: RegExp) =>
    text
      .match(new RegExp(`${label.source}\\s*:?\\s*([^\\n]{2,80})`, "i"))?.[1]
      ?.trim();
  const preparedFor = labeled(/prepared for|proposal for|client/);
  const firstLines = (pages[0] ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const name = fileName
    .replace(/\.pdf$/i, "")
    .replace(/[_]+/g, " ")
    .trim();
  const proposifyId = fileName.match(/^(\d{3,})[_ -]/)?.[1] ?? "";
  const title =
    name.replace(/^\d{3,}[_ -]+/, "").trim() ||
    firstLines[0] ||
    "Imported proposal";
  const signed =
    /signature certificate|electronically signed|signed (by|on)|accepted (by|on)|date signed/i.test(
      text,
    );
  const declined = /\bdeclined\b/i.test(text) && !signed;
  const signedAt = signed
    ? isoDate(
        text.match(
          new RegExp(
            `(?:signed|accepted)[^\\n]{0,60}?(${datePattern.source})`,
            "i",
          ),
        )?.[1],
      )
    : "";
  const contact = known
    ? { first_name: known.first_name, last_name: known.last_name }
    : (() => {
        const person =
          preparedFor && /^[A-Z][a-z]+ [A-Z][a-zA-Z'-]+$/.test(preparedFor)
            ? preparedFor.split(" ")
            : [];
        return { first_name: person[0] ?? "", last_name: person[1] ?? "" };
      })();
  return {
    title: title.slice(0, 300),
    company:
      known?.company ??
      (preparedFor && !/^[A-Z][a-z]+ [A-Z][a-zA-Z'-]+$/.test(preparedFor)
        ? preparedFor
        : ""),
    ...contact,
    email: known?.email ?? email,
    client_id: known?.id ?? null,
    date: isoDate(text.match(datePattern)?.[0]),
    outcome: (signed
      ? "signed"
      : declined
        ? "declined"
        : "unknown") as ImportOutcome,
    signed_at: signedAt,
    proposify_id: proposifyId,
  };
}

/** Reads an uploaded PDF and guesses its proposal details. */
export async function inspectImportPdf(
  repo: Repository,
  storage: Storage,
  ownEmails: string[],
  input: unknown,
) {
  const { sha256: hash, name } = z
    .object({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      name: z.string().min(1).max(300),
    })
    .parse(input);
  const bytes = await readImportPdf(repo, storage, hash);
  let pages: string[] = [];
  try {
    pages = await extractPdfText(bytes);
  } catch {
    pages = [];
  }
  const clients = (await repo.entities<Client>("clients")).filter(
    (c) => !c.archived_at,
  );
  return {
    sha256: hash,
    name,
    bytes: bytes.length,
    has_text: pages.some(Boolean),
    guess: guessFromPdf(pages, name, ownEmails, clients),
  };
}

const CSV_FIELDS = {
  proposify_id: /^(proposal )?id$|proposal.?id|document.?id/i,
  title: /^(proposal|document)?\s*(name|title)$|^proposal$/i,
  company: /company|client|organi[sz]ation|account/i,
  contact: /^(contact|recipient|client contact|signer)( name)?$/i,
  first_name: /first.?name/i,
  last_name: /last.?name|surname/i,
  email: /e-?mail/i,
  date: /created|sent( date)?|^date$/i,
  status: /status|stage/i,
  signed_at: /signed|won|accepted|closed/i,
} as const;
export type CsvField = keyof typeof CSV_FIELDS;

/** Reads a CSV export and guesses which column holds each detail. */
export function previewImportCsv(input: unknown) {
  const { csv } = z
    .object({ csv: z.string().min(1).max(1_900_000) })
    .parse(input);
  let records: string[][];
  try {
    records = parse(csv, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    }) as string[][];
  } catch {
    check(false, "That file couldn't be read as a CSV");
    return null as never;
  }
  check(records.length > 1, "The CSV has no rows");
  const [headers, ...rows] = records;
  check(rows.length <= 2000, "Import up to 2,000 rows at a time");
  const mapping: Partial<Record<CsvField, number>> = {};
  for (const [field, pattern] of Object.entries(CSV_FIELDS) as [
    CsvField,
    RegExp,
  ][]) {
    const index = headers.findIndex(
      (h, i) => pattern.test(h) && !Object.values(mapping).includes(i),
    );
    if (index >= 0) mapping[field] = index;
  }
  return { headers, rows, mapping };
}

export function outcomeFromStatus(status: string): ImportOutcome {
  const s = status.toLowerCase();
  if (/won|signed|accepted|approved|complete/.test(s)) return "signed";
  if (/lost|declined|rejected/.test(s)) return "declined";
  if (/sent|viewed|draft|open|pending|expired/.test(s)) return "not_signed";
  return "unknown";
}

export const ImportRowSchema = z.object({
  title: z.string().trim().min(1, "Add a title").max(300),
  company: z.string().trim().min(1, "Add a company").max(200),
  first_name: z.string().trim().max(100).default(""),
  last_name: z.string().trim().max(100).default(""),
  email: z.email("Add the client's email").max(254),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(""))
    .default(""),
  outcome: z.enum(importOutcomes),
  signed_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(""))
    .default(""),
  proposify_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]*$/, "Proposify IDs use letters, numbers and hyphens")
    .max(80)
    .default(""),
  pdf: z
    .object({
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      name: z.string().max(300),
    })
    .nullable()
    .default(null),
});
export type ImportRow = z.infer<typeof ImportRowSchema>;

/** Imports one reviewed row as an archived proposal. Existing clients are
    linked, never changed. Rows already imported are skipped. */
export async function importProposalRow(
  repo: Repository,
  storage: Storage,
  actor: Actor,
  input: unknown,
) {
  const row = ImportRowSchema.parse(input);
  const proposals = await repo.list();
  const duplicate = proposals.find(
    (p) =>
      (row.proposify_id && p.proposify_id === row.proposify_id) ||
      (row.pdf && p.files.some((f) => f.sha256 === row.pdf!.sha256)),
  );
  if (duplicate)
    return { status: "skipped" as const, proposal_id: duplicate.id };
  let text = "",
    bytes: Uint8Array | null = null;
  if (row.pdf) {
    bytes = await readImportPdf(repo, storage, row.pdf.sha256);
    try {
      text = (await extractPdfText(bytes)).join("\n");
    } catch {
      text = "";
    }
  }
  const email = row.email.toLowerCase();
  let client = (await repo.entities<Client>("clients")).find(
    (c) => c.email.toLowerCase() === email,
  );
  if (!client) {
    client = ClientSchema.parse({
      id: randomUUID(),
      company: row.company,
      first_name: row.first_name,
      last_name: row.last_name,
      email,
    });
    await repo.put("clients", client);
  }
  const now = new Date().toISOString();
  const created = row.date ? `${row.date}T12:00:00.000Z` : now;
  const signedAt =
    row.outcome === "signed"
      ? `${row.signed_at || row.date || now.slice(0, 10)}T12:00:00.000Z`
      : null;
  const p: Proposal = {
    id: randomUUID(),
    revision: 0,
    client,
    template_id: null,
    title: row.title,
    status: "archived",
    token: null,
    password_hash: null,
    valid_until: created,
    currency: "USD",
    source: "proposify_import",
    proposify_id: row.proposify_id || null,
    created_by: "system",
    created_at: created,
    updated_at: now,
    sent_at: null,
    first_viewed_at: null,
    client_signed_at: signedAt,
    completed_at: signedAt,
    content: [],
    quote: [],
    versions: [],
    signers: [],
    events: [],
    files: [],
    billing_links: [],
    jobs: [],
    search_text: [row.title, row.company, text].join("\n").slice(0, 500_000),
  } as Proposal;
  event(p, "created", actor, {
    source: "proposify_import",
    outcome: row.outcome,
    ...(row.proposify_id ? { proposify_id: row.proposify_id } : {}),
    ...(row.pdf ? { file_name: row.pdf.name } : {}),
  });
  if (row.pdf && bytes)
    p.files.push({
      id: randomUUID(),
      kind: "import",
      storage_path: importPdfPath(repo.workspaceId, row.pdf.sha256),
      sha256: row.pdf.sha256,
      bytes: bytes.length,
      created_at: now,
    });
  await repo.save(p, -1);
  return { status: "imported" as const, proposal_id: p.id };
}

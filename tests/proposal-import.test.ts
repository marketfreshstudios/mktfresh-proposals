import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { expect, it } from "vitest";
import { sha256 } from "../src/lib/content";
import { MemoryRepository } from "../src/lib/repository";
import { LocalStorage } from "../src/lib/storage";
import type { Client } from "../src/lib/model";
import { setup } from "./helpers";
import { seedIds } from "../seed/marketfresh";
import {
  pdfMarkdown,
  guessFromPdf,
  importProposalRow,
  importUploadTarget,
  inspectImportPdf,
  previewImportCsv,
  storeImportPdf,
} from "../src/lib/proposal-import";

const owner = { actor: "staff:owner", ip: "", user_agent: "" };

async function pdf(lines: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage();
  lines.forEach((line, i) =>
    page.drawText(line, { x: 40, y: 760 - i * 24, size: 12, font }),
  );
  return new Uint8Array(await doc.save());
}

it("uploads, reads and imports a Proposify PDF, linking an existing client without changing it", async () => {
  const repo = new MemoryRepository(),
    storage = new LocalStorage(
      join(await mkdtemp(join(tmpdir(), "yw-import-")), "store"),
    );
  const existing: Client = {
    id: crypto.randomUUID(),
    company: "Bennet Dental",
    first_name: "Amy",
    last_name: "Bennet",
    email: "amy@bennet.test",
    phone: "555",
    address: {},
    notes: "Keep me",
    qbo_customer_id: null,
    stripe_customer_id: null,
  };
  await repo.put("clients", existing);
  const bytes = await pdf([
    "Website Redesign",
    "Prepared for: Bennet Dental",
    "Questions? jon@mktfresh.test",
    "Signed by Amy Bennet amy@bennet.test on Mar 4, 2025",
  ]);
  const hash = sha256(bytes);
  const target = await importUploadTarget(repo, storage, {
    sha256: hash,
    bytes: bytes.length,
  });
  expect(target.upload).toEqual({
    url: `/api/imports/file/${hash}`,
    method: "POST",
  });
  await expect(
    storeImportPdf(repo, storage, hash, new TextEncoder().encode("nope")),
  ).rejects.toThrow("isn't a PDF");
  await storeImportPdf(repo, storage, hash, bytes);
  const info = await inspectImportPdf(repo, storage, ["jon@mktfresh.test"], {
    sha256: hash,
    name: "48213_Website Redesign.pdf",
  });
  expect(info.guess).toMatchObject({
    title: "Website Redesign",
    company: "Bennet Dental",
    email: "amy@bennet.test",
    client_id: existing.id,
    outcome: "signed",
    signed_at: "2025-03-04",
    proposify_id: "48213",
  });
  const row = {
    ...info.guess,
    company: "Someone else",
    first_name: "Changed",
    pdf: { sha256: hash, name: "48213_Website Redesign.pdf" },
  };
  const result = await importProposalRow(repo, storage, owner, row);
  expect(result.status).toBe("imported");
  const p = (await repo.get(result.proposal_id))!;
  expect(p).toMatchObject({
    status: "archived",
    source: "proposify_import",
    proposify_id: "48213",
    token: null,
    client_signed_at: "2025-03-04T12:00:00.000Z",
  });
  expect(p.jobs).toEqual([]);
  expect(p.files[0]).toMatchObject({ kind: "import", sha256: hash });
  expect(p.search_text).toContain("Prepared for: Bennet Dental");
  // The existing client was linked, not overwritten.
  expect(p.client.id).toBe(existing.id);
  const saved = (await repo.entities<Client>("clients")).find(
    (c) => c.id === existing.id,
  )!;
  expect(saved).toMatchObject({ first_name: "Amy", company: "Bennet Dental" });
  // The same PDF or Proposify ID never imports twice.
  expect(await importProposalRow(repo, storage, owner, row)).toEqual({
    status: "skipped",
    proposal_id: p.id,
  });
  expect(
    (await importUploadTarget(repo, storage, { sha256: hash, bytes: 10 }))
      .duplicate_of,
  ).toEqual({ id: p.id, title: "Website Redesign" });
});

it("imports CSV rows as new clients and rejects rows missing an email or a PDF that wasn't uploaded", async () => {
  const repo = new MemoryRepository(),
    storage = new LocalStorage(
      join(await mkdtemp(join(tmpdir(), "yw-import-")), "store"),
    );
  const preview = previewImportCsv({
    csv: 'Proposal Name,Company,Contact,Email,Status,Created,Proposal ID\n"Logo, refresh",Acme,Jane Doe,jane@acme.test,Won,2024-11-02,991\n',
  });
  expect(preview.mapping).toMatchObject({
    title: 0,
    company: 1,
    contact: 2,
    email: 3,
    status: 4,
    date: 5,
    proposify_id: 6,
  });
  expect(preview.rows[0][0]).toBe("Logo, refresh");
  const result = await importProposalRow(repo, storage, owner, {
    title: "Logo, refresh",
    company: "Acme",
    first_name: "Jane",
    last_name: "Doe",
    email: "Jane@Acme.test",
    date: "2024-11-02",
    outcome: "declined",
    proposify_id: "991",
  });
  const p = (await repo.get(result.proposal_id))!;
  expect(p.client.email).toBe("jane@acme.test");
  expect(p.client_signed_at).toBeNull();
  expect(p.events[0].metadata).toMatchObject({ outcome: "declined" });
  await expect(
    importProposalRow(repo, storage, owner, {
      title: "X",
      company: "Y",
      email: "",
      outcome: "unknown",
    }),
  ).rejects.toThrow();
  await expect(
    importProposalRow(repo, storage, owner, {
      title: "X",
      company: "Y",
      email: "y@y.test",
      outcome: "unknown",
      pdf: { sha256: "a".repeat(64), name: "x.pdf" },
    }),
  ).rejects.toThrow("didn't finish uploading");
});

it("ignores the agency's own emails when guessing the client", () => {
  const guess = guessFromPdf(
    [
      "Proposal\nContact jon@mktfresh.test or franz@mktfresh.test\nlee@client.test",
    ],
    "Proposal.pdf",
    ["jon@mktfresh.test"],
    [],
  );
  expect(guess.email).toBe("lee@client.test");
  expect(guess.outcome).toBe("unknown");
});

it("turns a PDF's text into an editable draft on a template", async () => {
  const { repo, service } = await setup();
  const storage = new LocalStorage(
    join(await mkdtemp(join(tmpdir(), "yw-import-")), "store"),
  );
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage();
  let y = 760;
  const line = (text: string, size = 11, f = font, gap = 16) => {
    page.drawText(text, { x: 40, y, size, font: f });
    y -= gap;
  };
  line("Website Refresh for Harbor Dental", 24, bold, 40);
  line("Overview", 16, bold, 26);
  line("We'll rebuild the site so new patients can book online. The current");
  line("site is slow on phones and *hard* to update.", 11, font, 28);
  line("What's included", 16, bold, 26);
  line("• New homepage and 6 service pages");
  line("• Online booking with {{reminders}}", 11, font, 28);
  line("Timeline", 16, bold, 26);
  line("Launch in 6 weeks.");
  const bytes = new Uint8Array(await doc.save());
  const markdown = await pdfMarkdown(bytes);
  expect(markdown).toBe(
    [
      "# Website Refresh for Harbor Dental",
      "## Overview",
      "We'll rebuild the site so new patients can book online. The current site is slow on phones and \\*hard\\* to update.",
      "## What's included",
      "- New homepage and 6 service pages\n- Online booking with { {reminders} }",
      "## Timeline",
      "Launch in 6 weeks.",
    ].join("\n\n"),
  );
  const hash = sha256(bytes);
  await storeImportPdf(repo, storage, hash, bytes);
  const result = await importProposalRow(
    repo,
    storage,
    owner,
    {
      title: "Website Refresh",
      company: "Harbor Dental",
      first_name: "Amy",
      last_name: "Harbor",
      email: "amy@harbor.test",
      outcome: "unknown",
      pdf: { sha256: hash, name: "Website Refresh.pdf" },
      as: "draft",
      template_id: seedIds.template,
    },
    service,
  );
  expect(result.status).toBe("drafted");
  const p = (await repo.get(result.proposal_id))!;
  expect(p.status).toBe("draft");
  expect(p.source).toBe("native");
  expect(p.client.email).toBe("amy@harbor.test");
  const types = p.content.map((b) => b.type);
  expect(types).toContain("pricing_table");
  expect(types).toContain("signature_block");
  expect(JSON.stringify(p.content)).toContain("book online");
  await expect(
    importProposalRow(
      repo,
      storage,
      owner,
      {
        title: "X",
        company: "Y",
        email: "y@y.test",
        outcome: "unknown",
        as: "draft",
        template_id: seedIds.template,
      },
      service,
    ),
  ).rejects.toThrow("needs a PDF");
});

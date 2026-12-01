import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { setup } from "../tests/helpers";

const shots = "docs/screenshots/proposal-import";
const capture = process.env.PROPOSAL_IMPORT_CAPTURE === "1";

async function pdf(lines: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage();
  lines.forEach((line, i) =>
    page.drawText(line, { x: 40, y: 760 - i * 24, size: 12, font }),
  );
  return Buffer.from(await doc.save());
}

test("owners import Proposify PDFs and a CSV from the Proposals screen", async ({
  page,
}) => {
  page.setDefaultTimeout(20000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const run = Date.now().toString(36);
  await page.goto("/proposals");
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await expect(page).toHaveURL(/\/proposals\/import$/);
  await expect(
    page.getByRole("heading", { name: "Import proposals" }),
  ).toBeVisible();
  const signed = await pdf([
    `Website Redesign ${run}`,
    "Prepared for: Harbor Dental",
    `Signed by Amy Harbor amy-${run}@harbor.test on Mar 4, 2025`,
  ]);
  const csv = [
    "Proposal Name,Company,Contact,Email,Status,Created,Proposal ID",
    `Website Redesign ${run},Harbor Dental,Amy Harbor,amy-${run}@harbor.test,Won,2025-02-20,7${run.length}01`,
    `Logo refresh ${run},Pine & Co,Lee Pine,,Lost,2024-10-01,`,
  ].join("\n");
  await page.locator('input[type="file"]').setInputFiles([
    {
      name: "proposals.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    },
    {
      name: `Website Redesign ${run}.pdf`,
      mimeType: "application/pdf",
      buffer: signed,
    },
  ]);
  await expect(
    page.getByRole("heading", { name: "Match the CSV columns" }),
  ).toBeVisible();
  await expect(page.locator(".import-mapping-grid select").first()).toHaveValue(
    "0",
  );
  const rows = page.locator(".import-table tbody tr");
  await expect(rows).toHaveCount(2);
  // The PDF attached to its CSV row by title.
  await expect(rows.nth(0).locator(".import-pdf")).toHaveText(
    `Website Redesign ${run}.pdf`,
  );
  await expect(rows.nth(0).getByLabel("Outcome")).toHaveValue("signed");
  await expect(rows.nth(1).getByLabel("Outcome")).toHaveValue("declined");
  // A row without an email can't be imported until one is added.
  await expect(rows.nth(1)).toContainText("Add the client's email");
  const button = page.getByRole("button", { name: /^Import \d proposals?$/ });
  await expect(button).toHaveText("Import 1 proposal");
  await rows.nth(1).getByLabel("Email").fill(`lee-${run}@pine.test`);
  await expect(button).toHaveText("Import 2 proposals");
  if (capture) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/review-1440.png`, fullPage: true });
  }
  await button.click();
  await expect(
    page.getByRole("status").filter({ hasText: "2 imported" }),
  ).toBeVisible();
  await expect(rows.nth(0)).toContainText("Imported");
  await expect(
    page.getByRole("link", { name: "See imported proposals" }),
  ).toHaveAttribute("href", "/proposals?view=imported");
  if (capture)
    await page.screenshot({ path: `${shots}/done-1440.png`, fullPage: true });
  // Importing the same PDF again is caught before upload.
  await page.locator('input[type="file"]').setInputFiles([
    {
      name: `Website Redesign ${run}.pdf`,
      mimeType: "application/pdf",
      buffer: signed,
    },
  ]);
  await expect(page.locator(".import-table tbody tr")).toHaveCount(2);
  await page.goto("/proposals?view=imported");
  await expect(page.getByText(`Website Redesign ${run}`)).toBeVisible();
});

test("an unsigned PDF can become an editable draft on a template", async ({
  page,
  request,
}) => {
  page.setDefaultTimeout(20000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const run = Date.now().toString(36);
  const headers = { Authorization: "Bearer e2e-staff-secret-only" };
  const { settings } = await setup();
  const templateName = `Import drafts ${run}`;
  for (const [path, data] of [
    ["workspace_settings", settings],
    [
      "templates",
      {
        id: crypto.randomUUID(),
        name: templateName,
        active: true,
        content: [
          { id: crypto.randomUUID(), type: "heading", text: "Scope", level: 1 },
          { id: crypto.randomUUID(), type: "pricing_table" },
          { id: crypto.randomUUID(), type: "signature_block", role: "client" },
          { id: crypto.randomUUID(), type: "signature_block", role: "company" },
        ],
        default_quote: [],
      },
    ],
  ] as const) {
    const r = await request.post(`/api/${path}`, { headers, data });
    expect(r.ok(), await r.text()).toBe(true);
  }
  await page.goto("/proposals/import");
  await page.locator('input[type="file"]').setInputFiles([
    {
      name: `Brand Plan ${run}.pdf`,
      mimeType: "application/pdf",
      buffer: await pdf([
        `Brand Plan ${run}`,
        "Prepared for: Oak Studio",
        `Contact: kim-${run}@oak.test`,
        "We'll write a clear brand guide for the team.",
      ]),
    },
  ]);
  const row = page.locator(".import-table tbody tr").first();
  // Unsigned PDFs start as new drafts.
  await expect(row.getByLabel("Import as")).toHaveValue("draft");
  await expect(row.getByLabel("Outcome")).toBeDisabled();
  const template = page.getByLabel("Template for new drafts");
  await expect(template).toBeVisible();
  if (!(await template.inputValue())) await template.selectOption({ index: 1 });
  await row.getByLabel("Company").fill("Oak Studio");
  if (process.env.PROPOSAL_IMPORT_CAPTURE === "1") {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/draft-1440.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Import 1 proposal" }).click();
  const link = row.getByRole("link", { name: "Draft created" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/proposals\/[0-9a-f-]{36}$/);
  await expect(
    page.getByText("We'll write a clear brand guide for the team.").first(),
  ).toBeVisible();
});

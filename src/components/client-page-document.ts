import { resolveCoverGraphics } from "../lib/cover-graphics";
import { sizeListMarkers } from "../lib/list-markers";
import { fitStoredImages } from "../lib/image-size";
import {
  printContent,
  printCss,
  printPageCss,
  paginatePrintDocument,
} from "../lib/document-print";
import { applyPagePlan, plannedPrintCss } from "../lib/planned-print";
import type { PagePlan } from "../lib/page-plan";
import { documentStyleCss } from "../lib/proposal-styles";
import { fontFamily } from "../lib/proposal-fonts";
import { signatureHtml } from "../lib/signature-presentation";
import { readableDate } from "../lib/validity";
import { pageBandCss, pageBandHtml } from "../lib/page-band-render";
import { pageGeometry } from "../lib/page-bands";
import { bandPages, resolvedBandPages } from "../lib/band-overrides";
import { orderedItems, visibleQuote } from "../lib/quote-model";
import { QuoteSchema } from "../lib/model";
import type { PublicProposal } from "./client-proposal";
/** The public print source is the PDF source, without internal billing metadata. */
export function clientDocumentHtml(
  p: PublicProposal,
  logo?: string,
  plan = p.pagination,
  logoIcon?: string,
  signatureSeparator?: " | ",
) {
  const signatures = Object.fromEntries(
    p.signers.map((s) => [
      s.role,
      signatureHtml({
        role: s.role,
        separator: signatureSeparator,
        name: s.name,
        title: s.title,
        company:
          s.company ||
          (s.role === "client" ? p.recipient.company : p.company.name),
        image: s.kind === "drawn" ? s.image : undefined,
        typedName: s.kind === "typed" ? s.typed_name || s.name : undefined,
        date: readableDate(s.signed_at, p.timezone),
      }),
    ]),
  );
  const quote = QuoteSchema.parse(
    p.quote.map((i) => ({
      ...i,
      plan_terms: p.client_item_terms?.[i.id]
        ? { client_copy: p.client_item_terms[i.id] }
        : undefined,
    })),
  );
  return printContent({
    cover: p.cover,
    title: p.title,
    company: p.recipient.company,
    sender: p.contact.name,
    validity: p.variables["proposal.valid_until"] ?? "",
    content: p.content,
    quote,
    variables: p.variables,
    currency: p.currency,
    cents: p.money_cents,
    currentLayout: !!p.resolved_styles?.layout,
    planned: !!plan,
    styles: p.resolved_styles,
    pagination: plan,
    logo,
    logoIcon,
    accent: p.company.accent_colour,
    workspace: p.company.name,
    legalName: p.company.legal_name,
    signatory: {
      name: p.company.signatory_name ?? "",
      title: p.company.signatory_title ?? "",
    },
    signatureBlocks: signatures,
    signatureSeparator,
  });
}
export function clientDocumentCss(p: PublicProposal) {
  return `${printCss}${pageBandCss}${printPageCss(p.resolved_styles, p.header_footer, false)}${plannedPrintCss}${`.proposal-typography{--proposal-body:${fontFamily(p.proposal_fonts?.body)};--proposal-heading:${fontFamily(p.proposal_fonts?.heading)}}`}${documentStyleCss(p.resolved_styles, p.company.accent_colour, p.content)}
  .client-canonical{font:400 16px/1.65 var(--proposal-body,"Source Serif 4",serif);color:#25241f;overflow-wrap:anywhere;--font-ui:"Instrument Sans",system-ui,sans-serif;--font-mono:"IBM Plex Mono",monospace}
  .client-canonical .print-root{font:400 16px/1.65 var(--proposal-body,"Source Serif 4",serif);color:inherit}
  `;
}
export function paginateClientDocument(
  stage: HTMLElement,
  p: PublicProposal,
  logo?: string,
  frozen: PagePlan | null | undefined = p.pagination,
  logoIcon?: string,
  signatureSeparator?: " | ",
): ReturnType<typeof paginateClientDocumentOnce> {
  // The plan frozen at send fits the choices it was made with. If the
  // client's choices make a planned page overflow (a taller option replaced
  // a shorter one), break the pages afresh, as the signed PDF does.
  const output = paginateClientDocumentOnce(
    stage,
    p,
    logo,
    frozen ?? undefined,
    logoIcon,
    signatureSeparator,
  );
  return frozen && output.overflow
    ? paginateClientDocumentOnce(
        stage,
        p,
        logo,
        undefined,
        logoIcon,
        signatureSeparator,
      )
    : output;
}

function paginateClientDocumentOnce(
  stage: HTMLElement,
  p: PublicProposal,
  logo: string | undefined,
  plan: PagePlan | undefined,
  logoIcon?: string,
  signatureSeparator?: " | ",
) {
  stage.innerHTML = clientDocumentHtml(
    p,
    logo,
    plan,
    logoIcon,
    signatureSeparator,
  );
  let root = stage.querySelector<HTMLElement>(".print-root")!;
  // No nested main landmark inside the client flow's existing main.
  const neutral = stage.ownerDocument.createElement("div");
  neutral.className = root.className;
  neutral.dataset.currentLayout = "true";
  if (root.dataset.finalOiot)
    neutral.dataset.finalOiot = root.dataset.finalOiot;
  neutral.append(...root.childNodes);
  root.replaceWith(neutral);
  root = neutral;
  // Annotate before splitting: a pricing block can continue across several pages.
  // Array indices in a continued fragment would refer to the wrong product.
  const items = orderedItems(visibleQuote(QuoteSchema.parse(p.quote)));
  for (const table of root.querySelectorAll<HTMLElement>(
    '[data-print-kind="pricing_table"]',
  ))
    [...table.querySelectorAll<HTMLElement>(".print-pricing-card")].forEach(
      (card, index) => {
        if (items[index]) card.dataset.clientItemId = items[index].id;
      },
    );
  resolveCoverGraphics(root);
  fitStoredImages(root);
  sizeListMarkers(root);
  const overflow = plan
    ? applyPagePlan(root, plan).overflow_pages.length > 0
    : false;
  if (!plan)
    paginatePrintDocument(root, Boolean(p.preview_can_send && p.header_footer));
  // The unplanned PDF paginator emits atoms rather than source wrappers.
  for (const atom of root.querySelectorAll<HTMLElement>("[data-source-block]"))
    if (!atom.dataset.printBlock)
      atom.dataset.printBlock = atom.dataset.sourceBlock;
  const bindings = p.header_footer
    ? resolvedBandPages(p.header_footer, bandPages(p.content, plan))
    : [];
  const sheets = [
    ...root.querySelectorAll<HTMLElement>(":scope > .print-sheet"),
  ];
  sheets.forEach((sheet, n) => {
    const g = pageGeometry(p.resolved_styles, p.header_footer, n + 1);
    sheet.dataset.clientPage = String(n + 1);
    sheet.dataset.contentHeight = String(g.content.height);
    Object.assign(sheet.style, {
      height: `${g.frameHeight}px`,
      padding: `${g.before}px 0 ${g.after}px`,
      position: "relative",
    });
    sheet.style.setProperty("--print-content-height", `${g.content.height}px`);
    sheet.style.setProperty("--print-sheet-height", `${g.frameHeight}px`);
    const body = stage.ownerDocument.createElement("div");
    body.className = "client-sheet-content";
    body.dataset.contentHeight = String(g.content.height);
    body.style.height = `${g.content.height}px`;
    body.append(...sheet.childNodes);
    sheet.append(body);
    for (const kind of ["header", "footer"] as const) {
      const html = pageBandHtml({
        hf: p.header_footer,
        kind,
        page: n + 1,
        pageCount: sheets.length,
        values: p.variables,
        styles: p.resolved_styles,
        logo,
        logoIcon,
        print: true,
        inContent: true,
        band: bindings[n]?.[kind].value,
      });
      if (html)
        sheet.insertAdjacentHTML(
          kind === "header" ? "afterbegin" : "beforeend",
          html,
        );
    }
  });
  resolveCoverGraphics(root);
  fitStoredImages(root);
  return { root, sheets, plan, overflow };
}

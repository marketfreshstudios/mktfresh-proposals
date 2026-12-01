import { z } from "zod";
import { variables } from "./content";
import { markdownImages } from "./connector-images";
import { proposalMarkdownBlocks } from "./connector-proposal-markdown";
import { readDocumentsForDraft } from "./documents";
import { assembleDraftContent } from "./draft-layout";
import type {
  Actor,
  Client,
  Item,
  Proposal,
  SavedBlock,
  Template,
} from "./model";
import type { WorkspaceSettings } from "./workspace";
import { check } from "./model";
import { pageMetrics, resolveStyles } from "./proposal-styles";
import { pdfMarkdown, readImportPdf } from "./proposal-import";
import type { Repository } from "./repository";
import type { ProposalService } from "./service";
import type { Storage } from "./storage";
import { templateDefaultQuote } from "./template-quote";

/** Turns a PDF's text into an editable draft on a template, so it can be
    priced and sent from Yeswell (owner, 1 Dec). Layout and images don't
    carry over; the template adds pricing, terms and signatures. */
export async function importPdfAsDraft(
  repo: Repository,
  storage: Storage,
  service: ProposalService,
  actor: Actor,
  input: {
    client: Client;
    title: string;
    template_id: string;
    pdf: { sha256: string; name: string };
  },
) {
  z.string().uuid().parse(input.template_id);
  const settings = (
    await repo.entities<WorkspaceSettings>("workspace_settings")
  )[0];
  check(settings, "Workspace settings required");
  const template = (await repo.entities<Template>("templates")).find(
    (t) => t.id === input.template_id && t.active,
  );
  check(template, "Choose an active template for new drafts");
  const bytes = await readImportPdf(repo, storage, input.pdf.sha256);
  let markdown = "";
  try {
    markdown = await pdfMarkdown(bytes);
  } catch {
    markdown = "";
  }
  check(
    markdown.trim().length > 0,
    "This PDF has no readable text, so it can't become a draft. Import it as a past proposal instead.",
  );
  const quote = templateDefaultQuote(
    template,
    await repo.entities<Item>("pricing_items"),
  ).quote;
  const allowed = Object.keys(
    variables({
      client: input.client,
      title: input.title,
      quote,
      currency: "USD",
      valid_until: new Date().toISOString(),
      created_at: new Date().toISOString(),
      sent_at: null,
    } as Proposal),
  );
  const blocks = proposalMarkdownBlocks(markdown, {
    allowed,
    images: await markdownImages(""),
    width: pageMetrics(resolveStyles(settings, template.style_overrides))
      .contentWidth,
    saved: await repo.entities<SavedBlock>("content_library"),
  });
  return service.create(
    {
      client_id: input.client.id,
      template_id: template.id,
      title: input.title,
      brief: `Imported from ${input.pdf.name}`,
      document_versions: await readDocumentsForDraft(repo, actor),
      content: assembleDraftContent(
        blocks,
        template.content.filter((b) => b.type === "contract"),
      ),
    },
    actor,
  );
}

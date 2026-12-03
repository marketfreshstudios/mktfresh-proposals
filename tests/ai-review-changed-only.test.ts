import { expect, it } from "vitest";
import { setup, staff } from "./helpers";
import { aiTool } from "../src/lib/ai-tools";
import { contentSections, pendingSections } from "../src/lib/ai-review";

const scopes = ["proposals:read", "proposals:draft"];

it("an assistant edit reopens only the sections it changed", async () => {
  const { repo, service, draft } = await setup();
  const ai = {
    actor: "ai:Claude",
    workspace_id: repo.workspaceId,
    ip: "",
    user_agent: "MCP",
  };
  const created = (await aiTool(
    repo,
    ai,
    "create_proposal_draft",
    {
      client_id: draft.client.id,
      template_id: draft.template_id,
      title: "AI draft",
      brief: "Notes",
      content_markdown:
        "# Scope\n\nWe redesign the site.\n\n# Timeline\n\nSix weeks.",
    },
    scopes,
  )) as { id: string; revision: number };
  let p = (await repo.get(created.id))!;
  const ids = contentSections(p.content).map((s) => s.id);
  await service.reviewSections(
    p.id,
    { revision: p.revision, section_ids: ids, reviewed: true },
    staff,
  );
  p = (await repo.get(created.id))!;
  expect(pendingSections(p)).toEqual([]);

  // Same Scope, new Timeline wording: only Timeline waits for review.
  await aiTool(
    repo,
    ai,
    "update_proposal_draft",
    {
      id: p.id,
      revision: p.revision,
      content_markdown:
        "# Scope\n\nWe redesign the site.\n\n# Timeline\n\nEight weeks.",
    },
    scopes,
  );
  p = (await repo.get(created.id))!;
  expect(pendingSections(p)).toEqual(["Timeline"]);

  // A title-only assistant edit reopens nothing.
  await service.reviewSections(
    p.id,
    {
      revision: p.revision,
      section_ids: contentSections(p.content).map((s) => s.id),
      reviewed: true,
    },
    staff,
  );
  p = (await repo.get(created.id))!;
  await aiTool(
    repo,
    ai,
    "update_proposal_draft",
    { id: p.id, revision: p.revision, title: "Renamed" },
    scopes,
  );
  expect(pendingSections((await repo.get(created.id))!)).toEqual([]);
});

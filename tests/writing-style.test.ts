import { it, expect } from "vitest";
import { setup } from "./helpers";
import { aiTool, toolDefinitions } from "../src/lib/ai-tools";
import { DEFAULT_WRITING_STYLE, styleFlags } from "../src/lib/writing-style";
import type { Template } from "../src/lib/model";
import type { WorkspaceSettings } from "../src/lib/workspace";

const scopes = ["proposals:read", "proposals:draft", "templates:edit"];
async function fixture() {
  const f = await setup();
  const actor = {
    actor: "ai:Claude",
    workspace_id: f.repo.workspaceId,
    on_behalf_of_user_id: "00000000-0000-4000-8000-000000000001",
    on_behalf_of_name: "Alex Morgan",
    ip: "",
    user_agent: "MCP",
  };
  const call = (name: string, input: unknown) =>
    aiTool(f.repo, actor, name, input, scopes, f.service) as Promise<any>;
  return { ...f, call };
}

it("finds AI-style phrases as whole words, case-insensitive", () => {
  expect(
    styleFlags(
      "We'll SEAMLESSLY elevate your brand — in today’s market. Tailored plans.",
    ),
  ).toEqual(["—", "seamlessly", "elevate", "tailored", "in today's"]);
  expect(styleFlags("Our journeyman plumbers use an unlocked van.")).toEqual(
    [],
  );
});

it("gives assistants the workspace writing style and flags drafts that ignore it", async () => {
  const f = await fixture();
  expect(await f.call("get_writing_style", {})).toEqual({
    writing_style: DEFAULT_WRITING_STYLE,
    is_default: true,
  });
  const settings = (
    await f.repo.entities<WorkspaceSettings>("workspace_settings")
  )[0];
  await f.repo.put("workspace_settings", {
    ...settings,
    writing_style: "Short sentences. No exclamation marks.",
  });
  expect(await f.call("get_writing_style", {})).toEqual({
    writing_style: "Short sentences. No exclamation marks.",
    is_default: false,
  });
  for (const name of ["create_proposal_draft", "update_template"])
    expect(toolDefinitions.find((t) => t.name === name)!.description).toContain(
      "call get_writing_style",
    );

  const template = (await f.repo.entities<Template>("templates")).find(
    (t) => t.active,
  )!;
  const draft = await f.call("create_proposal_draft", {
    client_id: f.draft.client.id,
    template_id: template.id,
    title: "Website",
    brief: "x",
    content_markdown:
      "# Overview\n\nWe'll seamlessly elevate your site.\n\nWe start in March.",
  });
  expect(draft.style_flags).toHaveLength(1);
  expect(draft.style_flags[0].phrases).toEqual(["seamlessly", "elevate"]);
  expect(draft.style_note).toMatch(/Rewrite them/);
  const flagged = draft.content.find(
    (b: any) => b.id === draft.style_flags[0].block_id,
  );
  expect(flagged.ai_review.style_flags).toEqual(["seamlessly", "elevate"]);
  const fixed = await f.call("update_proposal_draft", {
    id: draft.id,
    revision: draft.revision,
    content_markdown:
      "# Overview\n\nWe'll rebuild your site.\n\nWe start in March.",
  });
  expect(fixed.style_flags).toEqual([]);
  expect(fixed.style_note).toBeUndefined();
});

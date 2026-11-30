import { it, expect } from "vitest";
import { setup } from "./helpers";
import { aiTool } from "../src/lib/ai-tools";
import type { Block, SavedBlock, Template } from "../src/lib/model";

const scopes = ["proposals:read", "proposals:draft", "templates:edit"];
const logo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const para = (text: string): Block => ({
  type: "paragraph",
  id: crypto.randomUUID(),
  content: {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  },
});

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
  const study = (name: string): SavedBlock => ({
    id: crypto.randomUUID(),
    name: `Case study: ${name}`,
    type: "group",
    version: 1,
    block: { type: "paragraph" },
    blocks: [
      {
        type: "image",
        id: crypto.randomUUID(),
        src: logo,
        alt: `${name} logo`,
        width_percent: 30,
      },
      { type: "heading", id: crypto.randomUUID(), level: 3, text: name },
      para(`What we did for ${name}.`),
    ],
  });
  const studies = ["North Star", "Harbor Dental", "Pine Law", "Blue Cafe"].map(
    study,
  );
  for (const s of studies) await f.repo.put("content_library", s);
  const template = (await f.repo.entities<Template>("templates")).find(
    (t) => t.active,
  )!;
  return { ...f, call, studies, template };
}
const columns = (content: Block[]) =>
  content.filter((b) => b.type === "columns");

it("places saved case studies side by side, two per row, with their logos", async () => {
  const f = await fixture();
  const [a, b, c, d] = f.studies;
  const draft = await f.call("create_proposal_draft", {
    client_id: f.draft.client.id,
    template_id: f.template.id,
    title: "Website",
    brief: "Four case studies",
    content_markdown: [
      "# Our work",
      "",
      ":::columns",
      `{{saved_block:${a.id}}}`,
      ":::column",
      `{{saved_block:${b.id}}}`,
      ":::",
      "",
      ":::columns 50-50",
      `{{saved_block:${c.id}}}`,
      ":::column",
      `{{saved_block:${d.id}}}`,
      ":::",
      "",
      "Thanks for reading.",
    ].join("\n"),
  });
  const rows = columns(draft.content);
  expect(rows).toHaveLength(2);
  const names = rows.map((row) =>
    row.columns!.items.map(
      (item) => item.content.find((x) => x.type === "heading")?.text,
    ),
  );
  expect(names).toEqual([
    ["North Star", "Harbor Dental"],
    ["Pine Law", "Blue Cafe"],
  ]);
  const first = rows[0].columns!.items[0].content;
  expect(first.map((x) => x.type)).toEqual(["image", "heading", "paragraph"]);
  expect(first[0].src).toBe(logo);
  // Linked like an editor insert, so the saved block's Used in counts it.
  expect(first.every((x) => x.saved_block_id === a.id)).toBe(true);
  expect(new Set(first.map((x) => x.saved_block_instance)).size).toBe(1);
  expect(
    draft.content.some(
      (x: Block) => x.type === "paragraph" && /Thanks/.test(JSON.stringify(x)),
    ),
  ).toBe(true);
});

it("keeps existing blocks on update and rejects bad directives", async () => {
  const f = await fixture();
  const [a, b] = f.studies;
  const draft = await f.call("create_proposal_draft", {
    client_id: f.draft.client.id,
    template_id: f.template.id,
    title: "Website",
    brief: "Two case studies",
    content_markdown: `# Our work\n\n:::columns\n{{saved_block:${a.id}}}\n:::column\n{{saved_block:${b.id}}}\n:::`,
  });
  const row = columns(draft.content)[0];
  const updated = await f.call("update_proposal_draft", {
    id: draft.id,
    revision: draft.revision,
    content_markdown: `# Why us\n\nWe build sites that last.\n\n{{block:${row.id}}}`,
  });
  const kept = columns(updated.content);
  expect(kept).toHaveLength(1);
  expect(kept[0]).toEqual(row);

  const bad = (content_markdown: string, message: RegExp) =>
    expect(
      f.call("create_proposal_draft", {
        client_id: f.draft.client.id,
        template_id: f.template.id,
        title: "Website",
        brief: "x",
        content_markdown,
      }),
    ).rejects.toThrow(message);
  await bad("{{saved_block:missing}}", /Saved block not found/);
  await bad(`{{block:${row.id}}}`, /update_proposal_draft/);
  await bad(`:::columns\nOne\n:::`, /needs 2 columns/);
  await bad(`:::columns\nOne\n:::column\nTwo`, /must end/);
  await bad(`:::columns\n:::columns\n:::`, /can't be nested/);
  await bad(`Text\n:::column\nMore`, /must follow/);
});

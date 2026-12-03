import { expect, it } from "vitest";
import { MemoryRepository } from "../src/lib/repository";

it("reads only the workspace events asked for", async () => {
  const repo = new MemoryRepository();
  const put = (id: string, type: string, entity_id?: string) =>
    repo.put("workspace_events", {
      id,
      type,
      created_at: new Date().toISOString(),
      metadata: entity_id ? { entity_id } : {},
    });
  await put("00000000-0000-4000-8000-00000000e001", "document_version");
  await put("00000000-0000-4000-8000-00000000e002", "font_uploaded");
  await put(
    "00000000-0000-4000-8000-00000000e003",
    "connector_template_updated",
    "t1",
  );
  await put("00000000-0000-4000-8000-00000000e004", "starter_reset", "t1");
  const ids = async (f: Parameters<typeof repo.workspaceEvents>[0]) =>
    (await repo.workspaceEvents<{ id: string }>(f)).map((e) => e.id.slice(-4));
  expect(await ids({ types: ["font_uploaded"] })).toEqual(["e002"]);
  expect(await ids({ entityId: "t1" })).toEqual(["e003", "e004"]);
  expect(
    await ids({
      types: ["starter_reset"],
      id: "00000000-0000-4000-8000-00000000e004",
      entityId: "t1",
    }),
  ).toEqual(["e004"]);
  expect(await ids({ types: [] })).toEqual([]);
});

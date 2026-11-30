import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ fixture: null as any, actor: null as any }));
vi.mock("../src/lib/auth", async (original) => ({
  ...(await original<typeof import("../src/lib/auth")>()),
  staff: async () => state.actor,
}));
vi.mock("../src/lib/runtime", () => ({
  runtime: () => state.fixture,
  allRuntimes: vi.fn(),
  publicRuntime: vi.fn(),
}));
import { handle } from "../src/lib/http";
import { setup, staff } from "./helpers";
import { claimLock, lockView, openedLabel } from "../src/lib/editor-lock";
import type { Template } from "../src/lib/model";

const franz = {
  ...staff,
  staff_name: "Franz",
  staff_email: "franz@example.test",
  actor: "staff:00000000-0000-4000-8000-000000000002",
};
const A = "session-franz-1",
  B = "session-jonathan-1";
beforeEach(async () => {
  state.fixture = await setup();
  state.actor = { ...staff, workspace_id: state.fixture.repo.workspaceId };
});
const as = (actor: typeof staff) =>
  (state.actor = { ...actor, workspace_id: state.fixture.repo.workspaceId });
async function call(method: string, path: string[], body?: unknown) {
  const url = `http://localhost/api/${path.join("/")}`;
  const response = await handle(
    new Request(url, {
      method,
      headers: {
        origin: "http://localhost",
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    path.map((p) => p.split("?")[0]),
  );
  return { status: response.status, data: await response.json() };
}

it("shows who is editing, lets someone take over and blocks the old tab's saves", async () => {
  const { draft } = state.fixture;
  const lock = ["editor-lock", "proposal", draft.id];
  as(franz);
  expect((await call("POST", lock, { session: A })).data).toMatchObject({
    mine: true,
    revision: draft.revision,
  });
  as(staff);
  const seen = await call("POST", lock, { session: B });
  expect(seen.data).toMatchObject({
    mine: false,
    holder: { name: "Franz", same_user: false },
  });
  const taken = await call("POST", lock, { session: B, force: true });
  expect(taken.data).toMatchObject({ mine: true, taken_from: "Franz" });

  // Franz's open tab can no longer save.
  as(franz);
  const blocked = await call("PATCH", ["proposals", draft.id], {
    revision: draft.revision,
    title: "Old tab",
    editor_session: A,
  });
  expect(blocked.status).toBe(423);
  expect(blocked.data.error).toBe("Alex Morgan took over editing");
  // Franz now looks without claiming.
  const peek = await call("GET", [
    ...lock.slice(0, 2),
    `${draft.id}?session=${A}`,
  ]);
  expect(peek.data).toMatchObject({
    mine: false,
    holder: { name: "Alex Morgan" },
  });

  // The holder saves normally, and edits without a session (the AI
  // connector) are never blocked by the lock.
  as(staff);
  const saved = await call("PATCH", ["proposals", draft.id], {
    revision: draft.revision,
    title: "New title",
    editor_session: B,
  });
  expect(saved.status).toBe(200);
  expect(
    (
      await call("PATCH", ["proposals", draft.id], {
        revision: saved.data.revision,
        title: "Assistant title",
      })
    ).status,
  ).toBe(200);
  const after = await call("POST", lock, { session: B });
  expect(after.data.changed_by).toMatchObject({ ai: false, session: null });

  // Releasing frees it for the next person.
  await call("POST", [...lock, "release"], { session: B });
  as(franz);
  expect((await call("POST", lock, { session: A })).data.mine).toBe(true);
});

it("locks templates and saved blocks the same way", async () => {
  const { repo, draft } = state.fixture;
  const template = (await repo.entities("templates")).find(
    (t: Template) => t.id === draft.template_id,
  ) as Template;
  as(franz);
  await call("POST", ["editor-lock", "template", template.id], { session: A });
  as(staff);
  expect(
    (
      await call("POST", ["editor-lock", "template", template.id], {
        session: B,
      })
    ).data.holder.name,
  ).toBe("Franz");
  const refused = await call("POST", ["templates"], {
    ...template,
    name: "Changed",
    editor_session: B,
  });
  expect(refused.status).toBe(423);
  as(franz);
  const ok = await call("POST", ["templates"], {
    ...template,
    name: "Changed",
    editor_session: A,
  });
  expect(ok.status).toBe(201);
  expect(
    (
      await call("POST", ["editor-lock", "saved_block", "missing"], {
        session: A,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await call("POST", ["editor-lock", "invoice", template.id], {
        session: A,
      })
    ).status,
  ).toBe(400);
});

it("expires a quiet lock and labels how long ago it was opened", () => {
  const now = Date.parse("2026-11-30T15:00:00Z");
  const first = claimLock(
    null,
    {
      kind: "proposal",
      doc_id: "p1",
      session: A,
      user_id: "u1",
      user_name: "Franz",
      force: false,
    },
    now,
  );
  const later = claimLock(
    first,
    {
      kind: "proposal",
      doc_id: "p1",
      session: B,
      user_id: "u2",
      user_name: "Jonathan",
      force: false,
    },
    now + 80_000,
  );
  expect(later).toMatchObject({ session: B, taken_from: null });
  expect(lockView(first, B, "u1", now + 80_000).holder).toBeNull();
  expect(lockView(first, B, "u1", now).holder?.same_user).toBe(true);
  expect(openedLabel(first.since, now + 30_000)).toBe("opened just now");
  expect(openedLabel(first.since, now + 4 * 60_000)).toBe("opened 4 min ago");
  expect(openedLabel(first.since, now + 125 * 60_000)).toBe("opened 2 hr ago");
});

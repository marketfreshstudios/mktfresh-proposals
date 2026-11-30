import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

it("claims, renews, expires, takes over and releases editor locks", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;" +
        "create table workspaces(id uuid primary key);",
    );
    await db.exec(
      await readFile(
        "supabase/migrations/20261130200631_editor_locks.sql",
        "utf8",
      ),
    );
    const ws = crypto.randomUUID();
    await db.query("insert into workspaces values($1)", [ws]);
    type Row = {
      session: string;
      user_name: string;
      taken_from: string | null;
    };
    const claim = async (session: string, name: string, force = false) =>
      (
        await db.query<Row>(
          "select * from claim_editor_lock($1,'proposal','doc-1',$2,$3,$3,$4,75)",
          [ws, session, name, force],
        )
      ).rows[0];
    expect((await claim("session-a1", "Franz")).session).toBe("session-a1");
    // Someone else sees the holder and does not take it.
    expect((await claim("session-b1", "Jonathan")).session).toBe("session-a1");
    // The holder renews.
    expect((await claim("session-a1", "Franz")).session).toBe("session-a1");
    // Take over records whose live lock was taken.
    const taken = await claim("session-b1", "Jonathan", true);
    expect(taken).toMatchObject({
      session: "session-b1",
      taken_from: "Franz",
    });
    expect((await claim("session-a1", "Franz")).session).toBe("session-b1");
    // An expired lock is claimed without force and records no take over.
    await db.exec(
      "update editor_locks set seen_at = now() - interval '5 minutes'",
    );
    expect(await claim("session-a1", "Franz")).toMatchObject({
      session: "session-a1",
      taken_from: null,
    });
    // Release only removes your own lock.
    await db.query(
      "select release_editor_lock($1,'proposal','doc-1','session-b1')",
      [ws],
    );
    expect((await db.query("select * from editor_locks")).rows.length).toBe(1);
    await db.query(
      "select release_editor_lock($1,'proposal','doc-1','session-a1')",
      [ws],
    );
    expect((await db.query("select * from editor_locks")).rows.length).toBe(0);
    await expect(
      db.query(
        "select * from claim_editor_lock($1,'invoice','doc-1','session-a1','u','U',false,75)",
        [ws],
      ),
    ).rejects.toThrow();
    // Only the service role can use the table and functions.
    const grants = await db.query<{ grantee: string }>(
      "select grantee from information_schema.role_table_grants where table_name='editor_locks'",
    );
    expect(
      new Set(grants.rows.map((r) => r.grantee)).has("authenticated"),
    ).toBe(false);
    const fn = await db.query<{ ok: boolean }>(
      "select has_function_privilege('authenticated','claim_editor_lock(uuid,text,text,text,text,text,boolean,integer)','execute') as ok",
    );
    expect(fn.rows[0].ok).toBe(false);
  } finally {
    await db.close();
  }
});

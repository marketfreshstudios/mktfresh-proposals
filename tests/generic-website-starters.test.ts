import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";
import { starterTemplates } from "../seed/starter-templates";
import type { Template } from "../src/lib/model";

const zero = "00000000-0000-4000-8000-000000000000";

it("new workspaces get the generic website and care-plan starters; existing templates are untouched", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role;create table public.workspaces(id uuid primary key);create table public.templates(id uuid primary key,workspace_id uuid references public.workspaces,data jsonb not null);create table public.pricing_items(id uuid primary key,workspace_id uuid,sku text,data jsonb);",
    );
    const seedMigrations = [
      "20261106151436_starter_templates",
      "20261106194431_cover_brand_defaults",
      "20261106203920_cover_layout_defaults",
      "20261107225320_social_media_starter",
      "20261108220213_american_english_starter_copy",
      "20261110105000_starter_cover_layouts",
      "20261110165350_website_starter_auto_graphic",
      "20261112034500_terms_after_pricing",
    ];
    // Every migration that rewrites the seed is in the replay.
    for (const name of await readdir("supabase/migrations"))
      if (
        name < "20261216180000" &&
        /seed_new_workspace_templates/.test(
          await readFile(`supabase/migrations/${name}`, "utf8"),
        )
      )
        expect(seedMigrations).toContain(name.replace(/\.sql$/, ""));
    for (const name of seedMigrations)
      await db.exec(await readFile(`supabase/migrations/${name}.sql`, "utf8"));
    const before = crypto.randomUUID();
    await db.query("insert into workspaces values ($1)", [before]);
    const rows = async (ws: string) =>
      (
        await db.query<{ data: Template }>(
          "select data from templates where workspace_id=$1 order by (data->>'starter_order')::int",
          [ws],
        )
      ).rows.map((r) => r.data);
    const existing = await rows(before);
    expect(JSON.stringify(existing)).toContain("Own It Over Time");

    const migration = await readFile(
      "supabase/migrations/20261216180000_generic_website_starters.sql",
      "utf8",
    );
    await db.exec(migration);
    await db.exec(migration); // safe to run twice
    expect(await rows(before)).toEqual(existing);

    const after = crypto.randomUUID();
    await db.query("insert into workspaces values ($1)", [after]);
    const seeded = await rows(after);
    expect(seeded.map(({ id, ...t }) => t)).toEqual(
      JSON.parse(
        JSON.stringify(starterTemplates(zero).map(({ id, ...t }) => t)),
      ),
    );
    const text = JSON.stringify(
      seeded.filter((t) =>
        ["website-design-build", "website-care-hosting"].includes(
          t.starter_key!,
        ),
      ),
    );
    expect(text).not.toMatch(/Own It|Care Lite|Care Standard|Care Pro/);
    expect(text).not.toContain(" · ");
  } finally {
    await db.close();
  }
});

it("the platform workspace keeps its own website and care-plan wording", () => {
  const own = JSON.stringify(
    starterTemplates("00000000-0000-4000-8000-000000000001", {
      marketfresh: true,
      catalog: [],
    }),
  );
  expect(own).toContain("Own It Over Time");
  expect(own).toContain("Care Lite");
});

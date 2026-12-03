import { expect, it } from "vitest";
import { setup } from "./helpers";
import { readiness } from "../src/lib/quote";
import type { Item } from "../src/lib/model";

it("lets a required choice group have no default: the client chooses", async () => {
  const { draft, repo } = await setup();
  const optional = draft.quote.slice(0, 2);
  expect(optional).toHaveLength(2);
  const quote = draft.quote.map((i) =>
    optional.includes(i)
      ? {
          ...i,
          optional: true,
          choice_group_id: "00000000-0000-4000-8000-0000000000a1",
          choice_group_required: true,
          default_selected: false,
        }
      : i,
  );
  const result = readiness(
    { ...draft, quote },
    await repo.entities<Item>("pricing_items"),
  );
  expect(result.errors.join(" ")).not.toMatch(/default/i);
  expect(result.warnings.join(" ")).toMatch(/client must choose/);
});

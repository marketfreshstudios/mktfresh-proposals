import { expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError, clientErrorMessage } from "../src/lib/model";

it("outside clients see our own messages and input checks, never internal errors", () => {
  // Security check 2026-12, finding 7.
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(clientErrorMessage(new AppError(409, "Reload and merge"), "x")).toBe(
    "Reload and merge",
  );
  const zod = z.object({ title: z.string() }).safeParse({ title: 1 });
  expect(clientErrorMessage(zod.error, "x")).toMatch(/^title: /);
  expect(
    clientErrorMessage(
      new Error(
        'duplicate key value violates unique constraint "proposals_pkey"',
      ),
      "Tool failed. Try again.",
    ),
  ).toBe("Tool failed. Try again.");
  expect(log).toHaveBeenCalledOnce();
  log.mockRestore();
});

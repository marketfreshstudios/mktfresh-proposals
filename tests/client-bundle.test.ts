import { it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

// Owner, 8 Dec: the staff app's first download stays small. Code reachable
// from the staff app through static imports (what loads before any screen
// opens) must not pull in Node-only modules, which ship a large crypto
// polyfill, or the rich-text and drag-and-drop libraries, which belong to the
// editor and Studio screens that load on demand.
const root = resolve(__dirname, "..");
const exts = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const resolveLocal = (from: string, spec: string) => {
  for (const e of exts) {
    const p = resolve(dirname(from), spec + e);
    try {
      if (existsSync(p)) {
        readFileSync(p);
        return p;
      }
    } catch {}
  }
  return null;
};
const staticImports = (file: string) =>
  [
    ...readFileSync(file, "utf8").matchAll(
      /^(?:import|export)\s+(type\s+)?[^;]*?from\s+"([^"]+)"/gms,
    ),
  ]
    .filter((m) => !m[1] && !/^import\s+type/.test(m[0]))
    .map((m) => m[2]);

function eagerGraph(entry: string) {
  const parent = new Map<string, string | null>([[entry, null]]);
  const packages: { spec: string; from: string }[] = [];
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    for (const spec of staticImports(file)) {
      if (!spec.startsWith(".")) {
        packages.push({ spec, from: file });
        continue;
      }
      const next = resolveLocal(file, spec);
      if (next && !parent.has(next)) {
        parent.set(next, file);
        queue.push(next);
      }
    }
  }
  const chain = (file: string) => {
    const out: string[] = [];
    for (let f: string | null | undefined = file; f; f = parent.get(f))
      out.push(relative(root, f));
    return out.reverse().join(" -> ");
  };
  return { files: [...parent.keys()], packages, chain };
}

it("the staff app's first download has no Node modules or editor libraries", () => {
  const { packages, chain } = eagerGraph(
    resolve(root, "src/components/staff-app.tsx"),
  );
  const banned = packages.filter(({ spec }) =>
    /^(node:|crypto$|fs$|path$|@tiptap\/|@dnd-kit\/)/.test(spec),
  );
  expect(banned.map((b) => `${b.spec} via ${chain(b.from)}`)).toEqual([]);
});

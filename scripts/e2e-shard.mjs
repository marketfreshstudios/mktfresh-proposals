#!/usr/bin/env node
// Prints the Playwright --test-list for one CI shard, balanced by each test's
// recorded time (e2e/test-timings.json), so every shard finishes at about the
// same moment. Every shard runs the same deterministic split.
//
//   node scripts/e2e-shard.mjs <shard> <total>   > shard.txt
//   node scripts/e2e-shard.mjs --update <report.json...>   refresh timings
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const TIMINGS = "e2e/test-timings.json";
const key = (file, titles) => `${file} › ${titles.join(" › ")}`;

function* walk(suite, titles) {
  for (const spec of suite.specs ?? [])
    yield { file: spec.file, titles: [...titles, spec.title], spec };
  for (const child of suite.suites ?? [])
    yield* walk(
      child,
      child.title && !child.title.endsWith(".ts")
        ? [...titles, child.title]
        : titles,
    );
}
const testsIn = (report) => report.suites.flatMap((s) => [...walk(s, [])]);

if (process.argv[2] === "--update") {
  const timings = JSON.parse(readFileSync(TIMINGS, "utf8"));
  for (const file of process.argv.slice(3))
    for (const t of testsIn(JSON.parse(readFileSync(file, "utf8")))) {
      const ms = t.spec.tests
        .flatMap((x) => x.results)
        .reduce((sum, r) => sum + (r.duration ?? 0), 0);
      if (ms > 0) timings[key(t.file, t.titles)] = Math.round(ms / 100) / 10;
    }
  const sorted = Object.fromEntries(
    Object.entries(timings).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(
    TIMINGS,
    JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"') + "\n",
  );
  console.error(`Updated ${Object.keys(sorted).length} timings`);
  process.exit(0);
}

const [shard, total] = process.argv.slice(2).map(Number);
if (!(shard >= 1 && total >= shard)) {
  console.error("usage: e2e-shard.mjs <shard> <total>");
  process.exit(2);
}
const report = JSON.parse(
  execFileSync("npx", ["playwright", "test", "--list", "--reporter=json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  }),
);
// Playwright's test list splits on "›", so a title containing it can't be
// selected and would silently drop out of every shard.
const clash = testsIn(report).find((t) =>
  t.titles.some((x) => x.includes("›")),
);
if (clash) {
  console.error(
    `Rename this test; its title contains "›": ${clash.file} › ${clash.titles.join(" / ")}`,
  );
  process.exit(1);
}
const timings = JSON.parse(readFileSync(TIMINGS, "utf8"));
const known = Object.values(timings).sort((a, b) => a - b);
// A test without a recorded time counts as a typical one.
const typical = known[Math.floor(known.length / 2)] ?? 5;
const tests = testsIn(report)
  .map((t) => ({ ...t, id: key(t.file, t.titles) }))
  .map((t) => ({ ...t, s: timings[t.id] ?? typical }))
  // Longest first; ties by id so every shard computes the same split.
  .sort((a, b) => b.s - a.s || a.id.localeCompare(b.id));
const bins = Array.from({ length: total }, () => ({ s: 0, tests: [] }));
for (const t of tests) {
  const bin = bins.reduce((min, b) => (b.s < min.s ? b : min));
  bin.s += t.s;
  bin.tests.push(t);
}
const mine = bins[shard - 1];
console.error(
  `Shard ${shard}/${total}: ${mine.tests.length} tests, about ${Math.round(mine.s)}s ` +
    `(range ${Math.round(Math.min(...bins.map((b) => b.s)))}–${Math.round(Math.max(...bins.map((b) => b.s)))}s)`,
);
for (const t of mine.tests)
  console.log(
    `${t.file}:${t.spec.line}:${t.spec.column} › ${t.titles.join(" › ")}`,
  );

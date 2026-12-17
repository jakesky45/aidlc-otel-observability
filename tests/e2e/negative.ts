// negative.ts: prove that the verify tool's checks catch real faults.
//
// Runs the verify tool on the fixture app (tests/fixtures/java-app) once
// correctly and once for each fault. The good run must PASS. Each fault run
// must FAIL, on the checks named for it. This is an end-to-end test: it
// downloads the pinned fixture collector on the first run (cached after
// that) and starts the service, so it is not part of `bun test`.
//
// Usage (from the repo root, after both builds in tests/fixtures:
// `mvn -B package -DskipTests` and `mvn -B package -DskipTests -Pagent`):
//   bun tests/e2e/negative.ts [--only <case>]

import { join } from "node:path";
import { CASES, ROOT, runCase, type Case } from "./cases.ts";

const OUT = join(ROOT, "tests/e2e/.out");

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
const results: { c: Case; problems: string[] }[] = [];
for (const c of CASES.filter((k) => !only || k.name === only)) {
  process.stdout.write(`\n=== ${c.name}: ${c.what}\n`);
  results.push({ c, problems: (await runCase(c, join(OUT, c.name))).problems });
}
process.stdout.write("\n=== Summary\n");
for (const { c, problems } of results) {
  process.stdout.write(`${problems.length ? "WRONG" : "OK   "}  ${c.name}${problems.length ? `: ${problems.join("; ")}` : ""}\n`);
}
const wrong = results.filter((r) => r.problems.length).length;
process.stdout.write(`\n${wrong === 0 ? "OK" : "WRONG"}: ${results.length - wrong} of ${results.length} cases behaved as expected.\n`);
process.exit(wrong === 0 ? 0 : 1);

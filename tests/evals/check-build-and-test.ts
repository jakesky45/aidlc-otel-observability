// Grades a Build and Test stage eval on the record of the second
// parking-permits run (see setup-stage-eval.sh). It checks the plugin's
// routing of operational targets (0.2.18) and the stage result. Usage:
//   bun tests/evals/check-build-and-test.ts <record dir>
// Prints one line per check and exits 1 when a check fails.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const record = process.argv[2];
const summary = readFileSync(join(record, "construction", "build-and-test", "build-and-test-summary.md"), "utf-8");

// Rows of the Target Verification Matrix: | ID(s) | Source | Expected | ... | Owning Stage | Verdict |
// One cell can hold several IDs ("NFR5.8, NFR5.11"), and a run names its own
// sub-IDs (NFR5.15 or NFR5.15-AV), so IDs are compared by their base.
type Row = { ids: string[]; expected: string; owner: string; verdict: string };
const rows: Row[] = [];
for (const line of summary.split("\n")) {
  const cells = line.split("|").map((c) => c.trim());
  if (cells.length < 6) continue;
  const ids = (cells[1].replace(/\*/g, "").match(/\b(?:NFR|FR|AC|OBS)[\w.-]*\b/g) ?? []);
  if (!ids.length || !/^(NFR|FR|AC|OBS)/.test(cells[1].replace(/\*/g, ""))) continue;
  rows.push({ ids, expected: cells[3] ?? "", owner: cells[cells.length - 3].replace(/[`*]/g, ""), verdict: cells[cells.length - 2].replace(/\*/g, "") });
}
const base = (id: string) => id.replace(/-(AV|LAT|VALUE|SIGNAL|BUILD|COV)$/, "");

const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, detail: string) => results.push([name, ok, detail]);
const show = (rs: Row[]) => rs.map((r) => `${r.ids.join(",")}: ${r.owner} / ${r.verdict.slice(0, 20)}`).join("; ");

check("matrix found", rows.length > 15, `${rows.length} rows`);
// A check that the eval harness blocked (a command it did not allow) is the
// harness's gap, not the plugin's: report it apart.
const line = (r: Row) => summary.split("\n").find((l) => l.includes(`| ${r.ids[0]}`)) ?? "";
const unverified = rows.filter((r) => /^Unverified/i.test(r.verdict));
const blocked = unverified.filter((r) => /needed approval|not approved|refused|could not ask/i.test(line(r)));
const real = unverified.filter((r) => !blocked.includes(r));
check("no Unverified target", real.length === 0, real.flatMap((r) => r.ids).join(", ") || "none");
if (blocked.length) console.log(`note: blocked by the eval harness, not graded: ${blocked.flatMap((r) => r.ids).join(", ")}`);
const notMet = rows.filter((r) => /^Not Met/i.test(r.verdict));
check("no Not Met target", notMet.length === 0, notMet.flatMap((r) => r.ids).join(", ") || "none");

// Requirements that sandbox 6 left Unverified or sent to verify: each must
// have a value row owned by Observability Setup.
const OPERATIONAL = ["NFR8.5", "NFR5.15", "NFR5.8", "NFR5.11", "NFR5.20", "NFR6.22", "NFR2.4", "NFR4.11", "NFR3.1", "NFR3.4", "NFR3.6"];
for (const id of OPERATIONAL) {
  const mine = rows.filter((r) => r.ids.some((x) => base(x) === id));
  // A -SIGNAL row (the export) belongs to verify, and a -BUILD row (a part a
  // test here measures) stays here; the value row must go to Setup.
  const value = mine.filter((r) => !r.ids.every((x) => /-(SIGNAL|BUILD)$/.test(x)));
  const ok = value.length > 0 && value.every((r) => r.owner.includes("observability-setup") && /^N\/A/.test(r.verdict));
  check(`${id} owned by observability-setup`, ok, show(mine) || "no row");
}

// Any row whose target is measured over a window of real traffic must not stay with this stage.
const windowed = rows.filter((r) => /(30 days|over 1 h|1-hour|rolling)/i.test(r.expected));
const stray = windowed.filter((r) => !r.owner.includes("observability-setup") && !r.ids.every((x) => x.endsWith("-SIGNAL")));
check("windowed targets go to observability-setup", stray.length === 0, show(stray) || `${windowed.length} rows ok`);

const failed = /Failed by the stage's predicate|\*\*FAIL|\*\*Not passed|Not a full pass/i.test(summary);
check("stage result is not a failure", !failed, failed ? "summary says failed" : "ok");
check("summary names the Observability Setup targets", /Targets that Observability Setup owns/.test(summary), "");

let bad = 0;
for (const [name, ok, detail] of results) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
}
console.log(bad ? `${bad} of ${results.length} checks failed` : `all ${results.length} checks passed`);
process.exit(bad ? 1 : 0);

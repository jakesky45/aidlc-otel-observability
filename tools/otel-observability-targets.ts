// otel-observability-targets.ts: checks that a stage gave a verdict to every
// target that Build and Test handed it.
//
//   bun otel-observability-targets.ts --record <record dir> --stage observability-setup
//   bun otel-observability-targets.ts --record <record dir> --stage otel-observability-verify
//
// It reads the Target Verification Matrix in
// <record>/construction/build-and-test/build-and-test-summary.md and lists the
// targets whose Owning Stage is the given stage. Then it reads the stage's
// list:
//   observability-setup        `## Targets from Build and Test` in
//                              <record>/operation/observability-setup/slo-config.md
//   otel-observability-verify  `## Targets` in
//                              <record>/construction/otel-observability-verify/otel-observability-verification.md
// Each target must have one line there that starts with its ID (in a table
// row or a list item) and gives one verdict: Met, Unverified or Not Met.
// It prints one line per target and exits 1 when a target is missing, has
// more than one line or has no verdict, and 2 when it cannot read the
// matrix. It changes nothing.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const STAGES: Record<string, { file: string[]; heading: string }> = {
  "observability-setup": { file: ["operation", "observability-setup", "slo-config.md"], heading: "Targets from Build and Test" },
  "otel-observability-verify": {
    file: ["construction", "otel-observability-verify", "otel-observability-verification.md"],
    heading: "Targets",
  },
};

const clean = (cell: string) => cell.replace(/[`*]/g, "").trim();
const cellsOf = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(clean);

// A stage name as a slug: "Observability Setup" and `observability-setup`
// are the same stage.
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The IDs of the matrix rows that the stage owns. The matrix is the first
// table under a `Target Verification Matrix` heading; its columns are found
// by their header names, so a run may add or reorder columns.
export function ownedTargets(summary: string, stage: string): string[] {
  const lines = summary.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => /^#+\s*Target Verification Matrix/i.test(l));
  if (start < 0) throw new Error("the Build and Test summary has no Target Verification Matrix");
  let header: string[] | undefined;
  let idCol = -1;
  let ownerCol = -1;
  const ids: string[] = [];
  let mentioned = false;
  const own = new RegExp(`(^|-)${slug(stage)}(-|$)`);
  for (const l of lines.slice(start + 1)) {
    if (!l.trim().startsWith("|")) {
      if (header) break; // the first table ends the matrix
      if (/^#{1,2}\s/.test(l)) break;
      continue;
    }
    const cells = cellsOf(l);
    if (!header) {
      header = cells.map((c) => c.toLowerCase());
      idCol = header.findIndex((h) => /target/.test(h) && /\bid\b/.test(h));
      if (idCol < 0) idCol = header.findIndex((h) => /target/.test(h));
      ownerCol = header.findIndex((h) => /owning stage/.test(h));
      if (idCol < 0 || ownerCol < 0) throw new Error("the matrix has no Target ID or Owning Stage column");
      continue;
    }
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    const owner = slug(cells[ownerCol] ?? "");
    if (owner.includes(slug(stage))) mentioned = true;
    if (own.test(owner) && cells[idCol]) ids.push(cells[idCol]);
  }
  if (ids.length === 0 && mentioned) throw new Error(`the matrix names ${stage} as an owner, but no row could be read as its own`);
  return ids;
}

// The lines of the stage's list: the section under its heading, up to the
// next heading of the same or a higher level.
export function listSection(text: string, heading: string): string[] | undefined {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => new RegExp(`^(#+)\\s*${heading}\\s*:?\\s*$`, "i").test(l));
  if (start < 0) return undefined;
  const level = (lines[start].match(/^#+/) ?? ["##"])[0].length;
  const out: string[] = [];
  let fenced = false;
  for (const l of lines.slice(start + 1)) {
    if (/^\s*(```|~~~)/.test(l)) fenced = !fenced;
    const m = !fenced && l.match(/^(#+)\s/);
    if (m && m[1].length <= level) break;
    if (!fenced) out.push(l);
  }
  return out;
}

const VERDICT = /\b(Not Met|Met|Unverified)\b/i;
const NAMES: Record<string, string> = { "not met": "Not Met", met: "Met", unverified: "Unverified" };
const name = (v: string | undefined) => (v ? NAMES[v.toLowerCase().replace(/\s+/g, " ")] : undefined);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type Result = { id: string; ok: boolean; detail: string };

export function checkTargets(ids: string[], section: string[]): Result[] {
  return ids.map((id) => {
    // The ID, not a longer ID that starts with it (U1-NFR4.2 is not
    // U1-NFR4.2/4.3-SIGNAL or U1-NFR4.20).
    const starts = new RegExp(`^${escape(id)}(?![\\w./–-])`);
    const lines = section.filter((l) => {
      const t = l.trim();
      const first = t.startsWith("|") ? cellsOf(t)[0] ?? "" : clean(t.replace(/^[-*]\s+/, ""));
      return (t.startsWith("|") || /^[-*]\s/.test(t)) && starts.test(first);
    });
    if (lines.length === 0) return { id, ok: false, detail: "no line in the list" };
    if (lines.length > 1) return { id, ok: false, detail: `${lines.length} lines in the list: give one` };
    // In a table the verdict is a cell of its own (its column may be named
    // Verdict or Status); in a list item, the last verdict word.
    const t = lines[0].trim();
    const own = new RegExp(`^${VERDICT.source}(?:$|[\\s.,;:(—-])`, "i");
    const verdict = t.startsWith("|")
      ? name(cellsOf(t).slice(1).map((c) => c.match(own)?.[1]).find(Boolean))
      : name([...t.matchAll(new RegExp(VERDICT.source, "gi"))].at(-1)?.[1]);
    return verdict ? { id, ok: true, detail: verdict } : { id, ok: false, detail: "the line gives no verdict (Met, Unverified or Not Met)" };
  });
}

export function main(argv: string[]): number {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const record = flag("--record");
  const stage = flag("--stage");
  if (!record || !stage || !STAGES[stage]) {
    process.stderr.write(`usage: otel-observability-targets.ts --record <record dir> --stage ${Object.keys(STAGES).join("|")}\n`);
    return 2;
  }
  const summaryFile = join(record, "construction", "build-and-test", "build-and-test-summary.md");
  if (!existsSync(summaryFile)) {
    process.stderr.write(`no Build and Test summary at ${summaryFile}\n`);
    return 2;
  }
  let ids: string[];
  try {
    ids = ownedTargets(readFileSync(summaryFile, "utf-8"), stage);
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)} (${summaryFile})\n`);
    return 2;
  }
  const { file, heading } = STAGES[stage];
  const listFile = join(record, ...file);
  const section = existsSync(listFile) ? listSection(readFileSync(listFile, "utf-8"), heading) : undefined;
  if (ids.length === 0) {
    process.stdout.write(`PASS: Build and Test gave ${stage} no targets\n`);
    return 0;
  }
  if (!section) {
    process.stdout.write(`FAIL: ${listFile} has no "## ${heading}" section; Build and Test gave this stage ${ids.length} target(s): ${ids.join(", ")}\n`);
    return 1;
  }
  const results = checkTargets(ids, section);
  for (const r of results) process.stdout.write(`${r.ok ? "PASS" : "FAIL"}  ${r.id}: ${r.detail}\n`);
  const missing = results.filter((r) => !r.ok);
  process.stdout.write(
    missing.length
      ? `\nFAIL: ${missing.length} of ${results.length} target(s) have no verdict in "## ${heading}": ${missing.map((r) => r.id).join(", ")}\n`
      : `\nPASS: all ${results.length} target(s) have a verdict\n`,
  );
  return missing.length ? 1 : 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));

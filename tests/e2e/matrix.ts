// matrix.ts: run the fixture cases many times, across collector and
// OpenTelemetry instrumentation versions, and log every result.
//
// It answers two questions that one run cannot:
//   - Are the checks reliable? A case that behaves differently in 1 round of
//     50 is a flaky check (the tool depends on export timing).
//   - Which versions work? The pinned collector and the one before it, the
//     current instrumentation release and the one before it, starter and agent.
//
// Each result is appended to a JSON Lines log as soon as it is known, so the
// run can be stopped at any time. Start it and leave it, for example:
//   caffeinate -i bun tests/e2e/matrix.ts --rounds 50
// Read the result with:
//   bun tests/e2e/matrix.ts --summary
//
// Options:
//   --rounds <n>            rounds of the whole matrix (default 1)
//   --collectors <a,b>      collector versions (default 0.167.0,0.166.0)
//   --otel <a,b>            instrumentation versions (default 2.34.0,2.33.1);
//                           the SDK version comes from each release's BOM
//   --cases <a,b>           case names (default: all)
//   --log <file>            the log (default tests/e2e/.out/matrix.jsonl)
//
// Needs Java 21, Maven and network access for the first build of each
// instrumentation version and the first run of each collector version.

import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CASES, ROOT, runCase } from "./cases.ts";

const OUT = join(ROOT, "tests/e2e/.out");
const FIXTURES = join(ROOT, "tests/fixtures");

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

const LOG = arg("log", join(OUT, "matrix.jsonl"));

interface Row {
  at: string;
  round: number;
  otel: string;
  sdk: string;
  collector: string;
  case: string;
  ok: boolean;
  problems: string[];
  failed: string[];
  seconds: number;
}

// ------------------------------------------------------------------ summary

function summary(): void {
  if (!existsSync(LOG)) {
    process.stdout.write(`no log at ${LOG}\n`);
    return;
  }
  const rows = readFileSync(LOG, "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Row);
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `otel ${r.otel} (sdk ${r.sdk}), collector ${r.collector}, ${r.case}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const rounds = new Set(rows.map((r) => r.round)).size;
  process.stdout.write(`${rows.length} results in ${rounds} round(s), from ${rows[0]?.at} to ${rows.at(-1)?.at}\n\n`);
  let flaky = 0;
  let broken = 0;
  for (const [key, rs] of [...groups].sort()) {
    const ok = rs.filter((r) => r.ok).length;
    const state = ok === rs.length ? "OK    " : ok === 0 ? "WRONG " : "FLAKY ";
    if (state === "FLAKY ") flaky++;
    if (state === "WRONG ") broken++;
    process.stdout.write(`${state} ${ok}/${rs.length}  ${key}\n`);
    if (ok < rs.length) {
      const reasons = new Map<string, number>();
      for (const r of rs.filter((x) => !x.ok)) {
        const why = r.problems.join("; ");
        reasons.set(why, (reasons.get(why) ?? 0) + 1);
      }
      for (const [why, n] of reasons) process.stdout.write(`         ${n}x ${why}\n`);
    }
  }
  process.stdout.write(`\n${groups.size} combinations: ${groups.size - flaky - broken} OK, ${flaky} flaky, ${broken} wrong\n`);
}

// ------------------------------------------------------------------- builds

async function sdkFor(otel: string): Promise<string> {
  const url = `https://repo1.maven.org/maven2/io/opentelemetry/instrumentation/opentelemetry-instrumentation-bom/${otel}/opentelemetry-instrumentation-bom-${otel}.pom`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`no instrumentation BOM ${otel}: HTTP ${res.status}`);
  const pom = await res.text();
  const m = pom.match(/<artifactId>opentelemetry-bom<\/artifactId>\s*<version>([^<]+)<\/version>/);
  if (!m) throw new Error(`the instrumentation BOM ${otel} names no opentelemetry-bom version`);
  return m[1];
}

function mvn(args: string[]): void {
  const r = Bun.spawnSync(["mvn", "-B", "-q", ...args], { cwd: FIXTURES, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`mvn ${args.join(" ")} failed:\n${r.stdout.toString()}${r.stderr.toString()}`.slice(0, 2000));
}

// Builds the fixture for one instrumentation version into its own directory,
// in the same layout as tests/fixtures/java-app (target/...).
async function build(otel: string): Promise<{ dir: string; sdk: string }> {
  const sdk = await sdkFor(otel);
  const dir = join(OUT, "builds", `otel-${otel}`);
  const target = join(dir, "target");
  if (existsSync(join(target, "fixture-app.jar")) && existsSync(join(target, "agent", "opentelemetry-javaagent.jar"))) {
    return { dir, sdk };
  }
  process.stdout.write(`building the fixture with instrumentation ${otel} (SDK ${sdk})\n`);
  const props = [`-Dopentelemetry-instrumentation.version=${otel}`, `-Dopentelemetry.version=${sdk}`, "-DskipTests"];
  mvn(["clean", "package", ...props]);
  mvn(["package", "-Pagent", ...props]);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  const built = join(FIXTURES, "java-app", "target");
  for (const f of ["fixture-app.jar", "fixture-app-agent.jar", "agent"]) {
    cpSync(join(built, f), join(target, f), { recursive: true });
  }
  return { dir, sdk };
}

// --------------------------------------------------------------------- main

if (process.argv.includes("--summary")) {
  summary();
  process.exit(0);
}

const rounds = Number(arg("rounds", "1"));
const collectors = list(arg("collectors", "0.167.0,0.166.0"));
const otels = list(arg("otel", "2.34.0,2.33.1"));
const names = list(arg("cases", CASES.map((c) => c.name).join(",")));
const cases = CASES.filter((c) => names.includes(c.name));
if (cases.length !== names.length) {
  process.stderr.write(`unknown case in --cases; the cases are: ${CASES.map((c) => c.name).join(", ")}\n`);
  process.exit(2);
}

mkdirSync(OUT, { recursive: true });
const builds = new Map<string, { dir: string; sdk: string }>();
let rebuilt = false;
for (const otel of otels) {
  const had = existsSync(join(OUT, "builds", `otel-${otel}`, "target", "fixture-app.jar"));
  builds.set(otel, await build(otel));
  rebuilt ||= !had;
}
// The builds above ran in tests/fixtures. Put its default build back, so
// negative.ts tests the versions in the pom.
if (rebuilt) {
  process.stdout.write("restoring the default fixture build\n");
  mvn(["clean", "package", "-DskipTests"]);
  mvn(["package", "-Pagent", "-DskipTests"]);
}

const total = rounds * otels.length * collectors.length * cases.length;
process.stdout.write(`${total} runs: ${rounds} round(s) x ${otels.length} instrumentation x ${collectors.length} collector x ${cases.length} cases. Log: ${LOG}\n`);

let n = 0;
for (let round = 1; round <= rounds; round++) {
  for (const otel of otels) {
    const b = builds.get(otel)!;
    for (const collector of collectors) {
      for (const c of cases) {
        n++;
        const t0 = Date.now();
        const dir = join(OUT, "matrix-run", c.name);
        const { problems, failed } = await runCase(c, dir, { appDir: b.dir, collectorVersion: collector, otelVersion: otel });
        const row: Row = {
          at: new Date().toISOString(),
          round,
          otel,
          sdk: b.sdk,
          collector,
          case: c.name,
          ok: problems.length === 0,
          problems,
          failed,
          seconds: Math.round((Date.now() - t0) / 100) / 10,
        };
        appendFileSync(LOG, `${JSON.stringify(row)}\n`);
        process.stdout.write(`[${n}/${total}] ${row.ok ? "OK   " : "WRONG"} round ${round} otel ${otel} collector ${collector} ${c.name}${row.ok ? "" : `: ${problems.join("; ")}`}\n`);
      }
    }
  }
}
process.stdout.write("\n");
summary();

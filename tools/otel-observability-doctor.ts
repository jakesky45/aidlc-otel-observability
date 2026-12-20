// otel-observability-doctor.ts: read-only checks for `/aidlc --doctor`.
//
// AI-DLC runs this script while the plugin is enabled, with
// AIDLC_PROJECT_DIR, AIDLC_HARNESS_DIR and AIDLC_PLUGIN_NAME set. It prints the
// doctor JSON contract on stdout and nothing else. It changes nothing.
//
// It checks that:
//   - the plugin's stage, sensor and tools are installed
//   - each core stage the plugin adds a step to has that step, before the
//     stage's Completion Handoff (a core release that renumbers its steps can
//     move a step to the wrong place)
//   - the verify stage's prerequisites are present: Java and `tar` (advisory)

import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const projectDir = process.env.AIDLC_PROJECT_DIR ?? process.cwd();
const harnessDir = process.env.AIDLC_HARNESS_DIR ?? ".claude";
const root = join(projectDir, harnessDir);
// The person's entry in this harness: Codex's is $aidlc.
const entry = harnessDir === ".codex" ? "$aidlc" : "/aidlc";
const syncFix = `Run \`${entry} plugin sync\` (or re-run the plugin's \`hooks/compose.ts\`).`;

type Check = { pass: boolean; label: string; fix: string; severity: "error" | "advisory" };
const checks: Check[] = [];

function installed(relativePath: string): void {
  checks.push({
    pass: existsSync(join(root, relativePath)),
    label: `${relativePath} installed`,
    fix: syncFix,
    severity: "error",
  });
}

installed("aidlc-common/stages/construction/otel-observability-verify.md");
installed("sensors/aidlc-otel-contract-signals.md");
installed("tools/aidlc-sensor-otel-contract-signals.ts");
installed("tools/otel-observability-verify.ts");
installed("tools/otel-observability-targets.ts");

// The core stages this plugin adds a step to.
export const TARGETS = [
  "inception/domain-design",
  "construction/nfr-requirements",
  "construction/nfr-design",
  "construction/infrastructure-design",
  "construction/code-generation",
  "construction/build-and-test",
  "operation/observability-setup",
];

// The plugin's steps in a composed stage, and whether each is before the
// stage's Completion Handoff. Exported for the tests.
export function placement(text: string): { steps: number; late: string[]; handoff: boolean } {
  const t = text.replace(/\r\n/g, "\n");
  const handoff = t.search(/^### Step \d+: Completion Handoff\b/m);
  const late: string[] = [];
  let steps = 0;
  for (const m of t.matchAll(/^### Step[^\n]*\(otel-observability\):[^\n]*$/gm)) {
    steps++;
    if (handoff >= 0 && (m.index ?? 0) > handoff) late.push(m[0]);
  }
  return { steps, late, handoff: handoff >= 0 };
}

for (const slug of TARGETS) {
  const file = join(root, "aidlc-common", "stages", `${slug}.md`);
  const text = existsSync(file) ? readFileSync(file, "utf-8") : "";
  const p = placement(text);
  checks.push({
    pass: p.steps > 0,
    label: `${slug}: otel-observability step present`,
    fix: syncFix,
    severity: "error",
  });
  checks.push({
    pass: p.steps === 0 || (p.handoff && p.late.length === 0),
    label: `${slug}: otel-observability step before Completion Handoff`,
    fix: "This AI-DLC release moved the stage's steps. Use a plugin release that supports it.",
    severity: "error",
  });
}

function onPath(command: string): boolean {
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir && existsSync(join(dir, command)));
}

const javaHome = process.env.JAVA_HOME;
checks.push({
  pass: Boolean(javaHome && existsSync(join(javaHome, "bin", "java"))) || onPath("java"),
  label: "Java found (Observability Verification starts a Java service)",
  fix: "Install a JDK and put `java` on PATH, or set JAVA_HOME.",
  severity: "advisory",
});
checks.push({
  pass: onPath("tar"),
  label: "`tar` found (Observability Verification unpacks the fixture collector)",
  fix: "Install `tar` and put it on PATH.",
  severity: "advisory",
});

if (import.meta.main) process.stdout.write(`${JSON.stringify({ checks })}\n`);

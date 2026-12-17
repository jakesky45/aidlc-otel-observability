// aidlc-sensor-otel-contract-signals.ts: ADVISORY sensor (otel-observability plugin).
//
// Reports the failed required checks in otel-observability-evidence.json.
// The dispatcher fires on every write under the record dir, so the sensor
// acts only on the evidence file or on the verification report beside it,
// and passes every other write through. Self-contained: no framework import.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const EVIDENCE = "otel-observability-evidence.json";
const REPORT = "otel-observability-verification.md";

function out(o: unknown): never {
  process.stdout.write(`${JSON.stringify(o)}\n`);
  process.exit(0);
}

export function evidencePathFor(outputPath: string): string | null {
  const name = basename(outputPath);
  if (name === EVIDENCE) return outputPath;
  if (name === REPORT) return join(dirname(outputPath), EVIDENCE);
  return null;
}

export function judge(evidence: { checks?: { id: string; pass: boolean; required: boolean; detail: string }[] }) {
  const failed = (evidence.checks ?? []).filter((c) => c.required && !c.pass).map((c) => `${c.id}: ${c.detail}`);
  return { pass: failed.length === 0, findings_count: failed.length, failed };
}

export function main(argv: string[]): void {
  let outputPath: string | undefined;
  for (let i = 0; i < argv.length; i++) if (argv[i] === "--output-path") outputPath = argv[++i];
  if (!outputPath) {
    process.stderr.write("aidlc-sensor-otel-contract-signals: --output-path is required\n");
    process.exit(1);
  }
  const evidencePath = evidencePathFor(outputPath);
  if (!evidencePath || !existsSync(evidencePath)) out({ pass: true, findings_count: 0, failed: [] });
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(evidencePath, "utf-8"));
  } catch (e) {
    process.stderr.write(`aidlc-sensor-otel-contract-signals: cannot parse ${evidencePath}: ${e instanceof Error ? e.message : e}\n`);
    process.exit(1);
  }
  out(judge(parsed as Parameters<typeof judge>[0]));
}

if (import.meta.main) main(process.argv.slice(2));

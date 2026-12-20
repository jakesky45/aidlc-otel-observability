// Tests of the plugin composed into an AI-DLC install.
//
// Composes dist/claude (run `aidlc-plugin-build.ts . claude` first) into a
// temporary copy of an AI-DLC Claude Code distribution, then checks that each
// plugin step lands in its core stage before that stage's Completion Handoff,
// and that `/aidlc --doctor` runs the plugin's doctor check with no failure.
// A core release that renumbers its steps fails this test.
//
// AIDLC_DIST names the distribution (default: ../aidlc-workflows/dist/claude).
// The tests are skipped when it or dist/claude is missing.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { placement, TARGETS } from "../tools/otel-observability-doctor.ts";

const ROOT = resolve(import.meta.dir, "..");
const PLUGIN_DIST = join(ROOT, "dist", "claude");
const AIDLC_DIST = resolve(process.env.AIDLC_DIST ?? join(ROOT, "..", "aidlc-workflows", "dist", "claude"));
const ready = existsSync(join(PLUGIN_DIST, "hooks", "compose.ts")) && existsSync(join(AIDLC_DIST, ".claude"));

// In CI the setup must be there: a skipped test would hide a broken job.
if (process.env.OTEL_PLUGIN_REQUIRE_COMPOSED && !ready) {
  test("the AI-DLC install and the plugin build are present", () => {
    expect({ aidlc: AIDLC_DIST, plugin: PLUGIN_DIST, ready }).toEqual({ aidlc: AIDLC_DIST, plugin: PLUGIN_DIST, ready: true });
  });
}

describe.skipIf(!ready)("composed into AI-DLC", () => {
  let tmp = "";
  let project = "";

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), "otel-observability-composed-"));
    project = join(tmp, "project");
    cpSync(AIDLC_DIST, project, { recursive: true });
    const env = { ...process.env, AIDLC_PLUGIN_ROOT: PLUGIN_DIST, AIDLC_PROJECT_DIR: project, AIDLC_HARNESS_DIR: ".claude" };
    const compose = spawnSync(process.execPath, [join(PLUGIN_DIST, "hooks", "compose.ts")], { cwd: project, env, encoding: "utf-8" });
    if (compose.status !== 0) throw new Error(`compose failed: ${compose.stderr || compose.stdout}`);
  }, 120_000);

  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  for (const slug of TARGETS) {
    test(`${slug}: the plugin's steps land before Completion Handoff`, () => {
      const text = readFileSync(join(project, ".claude", "aidlc-common", "stages", `${slug}.md`), "utf-8");
      const p = placement(text);
      expect(p.handoff).toBe(true);
      expect(p.steps).toBeGreaterThan(0);
      expect(p.late).toEqual([]);
    });
  }

  test("Build and Test hands the contract's operational targets to Observability Setup", () => {
    const text = readFileSync(join(project, ".claude", "aidlc-common", "stages", "construction/build-and-test.md"), "utf-8");
    expect(text).toContain("Targets that later stages own");
    const ours = text.indexOf("#### Operational targets");
    expect(ours).toBeGreaterThan(0);
    expect(text.indexOf("Owning Stage `observability-setup`", ours)).toBeGreaterThan(ours);
    expect(ours).toBeLessThan(text.indexOf("### Step 2"));
  });

  test("Observability Setup gives a verdict for the targets that Build and Test gave it", () => {
    const text = readFileSync(join(project, ".claude", "aidlc-common", "stages", "operation/observability-setup.md"), "utf-8");
    const ours = text.indexOf("Targets that Build and Test gave this stage");
    expect(ours).toBeGreaterThan(0);
    expect(ours).toBeLessThan(text.indexOf("Completion Handoff"));
  });

  test("Infrastructure Design keeps the agent out of the build and leaves the verify run to its stage", () => {
    const text = readFileSync(join(project, ".claude", "aidlc-common", "stages", "construction/infrastructure-design.md"), "utf-8");
    expect(text).toContain("The Java agent is not part of the Maven or Gradle build.");
    expect(text).toContain("Observability Verification owns its run.");
  });

  test("0.2.19: redaction covers every signal, and the targets tool runs with its path", () => {
    const stage = (slug: string) => readFileSync(join(project, ".claude", "aidlc-common", "stages", `${slug}.md`), "utf-8");
    expect(stage("construction/code-generation")).toContain('"otel.metrics.exemplar.filter", "always_off"');
    const setup = stage("operation/observability-setup");
    const run = setup.indexOf("bun .claude/tools/otel-observability-targets.ts --record <record> --stage observability-setup");
    expect(run).toBeGreaterThan(setup.indexOf("Targets that Build and Test gave this stage"));
    expect(run).toBeLessThan(setup.indexOf("Completion Handoff"));
    expect(stage("construction/otel-observability-verify")).toContain("--stage otel-observability-verify");
    expect(existsSync(join(project, ".claude", "tools", "otel-observability-targets.ts"))).toBe(true);
  });

  test("the verify stage is in the compiled stage graph", () => {
    const graph = readFileSync(join(project, ".claude", "tools", "data", "stage-graph.json"), "utf-8");
    expect(graph).toContain("otel-observability-verify");
  });

  test("doctor runs the plugin's check with no failure", () => {
    const doctor = spawnSync(
      process.execPath,
      [join(project, ".claude", "tools", "aidlc-utility.ts"), "doctor", "--verbose", "--project-dir", project],
      { cwd: project, encoding: "utf-8", env: { ...process.env, CLAUDE_PROJECT_DIR: project, AIDLC_HARNESS_DIR: ".claude" } },
    );
    const out = `${doctor.stdout ?? ""}${doctor.stderr ?? ""}`;
    expect(out).toContain("Plugin check (otel-observability):");
    const ours = out.split("\n").filter((l) => l.includes("otel-observability"));
    expect(ours.filter((l) => /fail|✗|\bERROR\b/i.test(l)), ours.join("\n")).toEqual([]);
  }, 120_000);
});

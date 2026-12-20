// Unit tests for otel-observability-targets.ts: the check that a stage gave a
// verdict to every target that Build and Test handed it.
import { describe, expect, test } from "bun:test";
import { checkTargets, listSection, ownedTargets } from "../tools/otel-observability-targets.ts";

const summary = `# Build and Test Summary

## Target Verification Matrix

| Target ID | Source | Expected | Actual | Evidence | Owning Stage | Verdict |
|-----------|--------|----------|--------|----------|--------------|---------|
| U1-NFR1.1-LOAD | U1 NFR1.1 | p95 ≤ 0.5 s at 20 rps | 0.0076 s | P1 | build-and-test | Met |
| U1-NFR1.1-VALUE | U1 NFR1.1 | p95 ≤ 0.5 s over 30 days | — | — | observability-setup | N/A: Observability Setup, later in this plan, writes the rule |
| U1-NFR2.1 | U1 NFR2.1 | 99.5% non-5xx over 30 days | — | — | \`observability-setup\` | N/A: Observability Setup ... |
| U1-NFR4.6 | U1 NFR4.6 | the alert fires | — | — | observability-setup | N/A: Observability Setup ... |
| U1-NFR4.2/4.3-SIGNAL | U1 NFR4.2 | exported | — | — | otel-observability-verify | N/A: Observability Verification ... |
| NFR6-CI | NFR6 | tests in CI | — | — | ci-pipeline (SKIP) | N/A |

### Targets that Observability Setup owns

U1-NFR1.1-VALUE, U1-NFR2.1 and U1-NFR4.6.

## Readiness
`;

// The seventh run's list: two of the three targets are missing.
const sloConfig = `# SLO configuration

## Apply availability

| SLO | Query |
|---|---|
| Apply availability | sum(...) |

## Targets from Build and Test

| Target | Rule | Verdict |
|---|---|---|
| U1-NFR4.6 — the facilities alert fires | \`CarParkFullRefusal\` in \`alarms.md\`. A window with no data is Met by RefusalCounterMissing | Met |

One target is Met.

## Notes
`;

describe("0.2.19: every handed target has a verdict", () => {
  test("reads the targets the stage owns from the matrix, by column name", () => {
    expect(ownedTargets(summary, "observability-setup")).toEqual(["U1-NFR1.1-VALUE", "U1-NFR2.1", "U1-NFR4.6"]);
    expect(ownedTargets(summary, "otel-observability-verify")).toEqual(["U1-NFR4.2/4.3-SIGNAL"]);
  });

  test("names each target that has no line in the list (the seventh run)", () => {
    const section = listSection(sloConfig, "Targets from Build and Test") ?? [];
    const r = checkTargets(ownedTargets(summary, "observability-setup"), section);
    expect(r.filter((x) => !x.ok).map((x) => x.id)).toEqual(["U1-NFR1.1-VALUE", "U1-NFR2.1"]);
    expect(r.find((x) => x.id === "U1-NFR4.6")?.detail).toBe("Met");
  });

  test("a mention of the target outside the list does not count", () => {
    const section = listSection(`${sloConfig}\nU1-NFR2.1 is measured by the Apply availability SLO: Met\n`, "Targets from Build and Test") ?? [];
    expect(checkTargets(["U1-NFR2.1"], section)[0].ok).toBe(false);
  });

  test("the verdict is the cell of its own, wherever its column is", () => {
    const report = `## Targets

| Target | Source | Status | Evidence |
|---|---|---|---|
| U1-NFR4.2/4.3-SIGNAL | U1 NFR4.2 | **Not Met** | metric not exported |
| U2-NFR4.9 | U2 NFR4.9 | Met | J3.span |
`;
    const r = checkTargets(["U1-NFR4.2/4.3-SIGNAL", "U2-NFR4.9"], listSection(report, "Targets") ?? []);
    expect(r.map((x) => x.detail)).toEqual(["Not Met", "Met"]);
  });

  test("a line with no verdict fails, and a list item is read as well", () => {
    const text = `## Targets from Build and Test

- U1-NFR1.1-VALUE: List latency SLO. Unverified until 30 days of traffic
- U1-NFR2.1: Apply availability SLO, written
`;
    const r = checkTargets(["U1-NFR1.1-VALUE", "U1-NFR2.1"], listSection(text, "Targets from Build and Test") ?? []);
    expect(r[0]).toEqual({ id: "U1-NFR1.1-VALUE", ok: true, detail: "Unverified" });
    expect(r[1].ok).toBe(false);
  });

  test("an ID is not matched by a longer one", () => {
    const text = `## Targets\n\n| U1-NFR2.10 | x | Met |\n`;
    expect(checkTargets(["U1-NFR2.1"], listSection(text, "Targets") ?? [])[0].ok).toBe(false);
  });

  test("a summary without the matrix is an error, not a pass", () => {
    expect(() => ownedTargets("# Build and Test Summary\n", "observability-setup")).toThrow("no Target Verification Matrix");
  });

  test("an owner written as a name, or with a note, is the same stage", () => {
    const t = summary.replace("| U1-NFR4.6 | U1 NFR4.6 | the alert fires | — | — | observability-setup |", "| U1-NFR4.6 | U1 NFR4.6 | the alert fires | — | — | Observability Setup (later) |");
    expect(ownedTargets(t, "observability-setup")).toContain("U1-NFR4.6");
  });

  test("a later table is not read as the matrix", () => {
    const t = summary.replace("### Targets that Observability Setup owns", "### Other\n\n| Target ID | Owning Stage |\n|---|---|\n| X-1 | observability-setup |\n\n### Targets that Observability Setup owns");
    expect(ownedTargets(t, "observability-setup")).not.toContain("X-1");
  });

  test("an ID does not match a longer ID with a slash or an en dash", () => {
    const text = "## Targets\n\n| U1-NFR4.2/4.3-SIGNAL | Met |\n| U1-NFR3.4–3.9 | Met |\n";
    const r = checkTargets(["U1-NFR4.2", "U1-NFR3.4"], listSection(text, "Targets") ?? []);
    expect(r.map((x) => x.ok)).toEqual([false, false]);
  });

  test("a verdict with trailing text counts, and two lines for one target fail", () => {
    const text = "## Targets\n\n| A-1 | rule | Unverified until 30 days of traffic |\n| B-2 | rule | Met. |\n| C-3 | x | Met |\n| C-3 | y | Met |\n";
    const r = checkTargets(["A-1", "B-2", "C-3"], listSection(text, "Targets") ?? []);
    expect(r.map((x) => x.detail)).toEqual(["Unverified", "Met", "2 lines in the list: give one"]);
  });

  test("a list item reads not met as Not Met", () => {
    const text = "## Targets\n\n- A-1: the rule lacks the window, so it is not met\n";
    expect(checkTargets(["A-1"], listSection(text, "Targets") ?? [])[0].detail).toBe("Not Met");
  });

  test("a heading inside a code block does not end the list", () => {
    const text = "## Targets\n\n```\n# a comment\n```\n| A-1 | rule | Met |\n";
    expect(checkTargets(["A-1"], listSection(text, "Targets") ?? [])[0].ok).toBe(true);
  });
});

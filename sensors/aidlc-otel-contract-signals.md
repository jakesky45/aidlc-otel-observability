---
id: otel-contract-signals
kind: deterministic
command: bun {{HARNESS_DIR}}/tools/aidlc-sensor-otel-contract-signals.ts
default_severity: advisory
description: Reports the failed required checks in otel-observability-evidence.json (otel-observability plugin, advisory)
category: document-shape
matches: "**/{aidlc-docs,intents}/**"
input_schema:
  output_path: string
  stage_slug: string
output_schema:
  pass: boolean
  findings_count: integer
  failed: array
timeout_seconds: 5
---

# otel-contract-signals sensor (otel-observability)

ADVISORY. Reads the evidence file that the verify tool writes
(`otel-observability-evidence.json`) and reports each required check that
failed: a missing entry span, a missing metric, a wrong service identity, or
log records without a trace id. A team can make it a gate.

The tool writes the evidence, not the agent, so the sensor also acts when the
agent writes `otel-observability-verification.md`: it then reads the evidence
file in the same directory. Any other write is a clean pass-through.

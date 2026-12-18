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

ADVISORY. Reads the evidence files that the verify tool writes
(`otel-observability-evidence.json`, or one
`otel-observability-evidence-<service>.json` for each service) and reports
each required check that failed. Examples: a wrong service identity or
instrumentation, a missing entry span, a span for an untraced path, a
missing metric, an alerting series that is not at 0 before the first
journey, a journey with no correlated log or without its log fields, an
SDK jar in the application jar, and `run.error` when the run stopped early.
A team can make it a gate.

The tool writes the evidence, not the agent, so the sensor also acts when the
agent writes `otel-observability-verification.md`: it then reads every
evidence file in the same directory. Any other write is a clean pass-through.

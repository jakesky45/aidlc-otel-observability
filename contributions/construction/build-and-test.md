---
target: build-and-test
plugin: otel-observability
adds:
  consumes:
    - artifact: otel-observability-contract
      required: false
fragments:
  - anchor: after-step:1
    order: 100
---

## fragment: after-step:1

### Step 1b (otel-observability): Targets that Observability Verification owns

Some observability targets need the running service to send its telemetry to
a collector over OTLP. Examples: OTLP export to a collector, the service
identity on the exported data, the entry span of a journey as exported, the
exported metrics, and trace ids on exported log records. Build and Test does
not run a collector. The Observability Verification stage
(`otel-observability-verify`) runs the service against the plugin's fixture
collector and checks these targets.

For each such target in the Target Verification Matrix, of a unit that has
`otel-observability-contract.md`:

- When `aidlc-state.md` lists `otel-observability-verify` as an `EXECUTE`
  stage whose checkbox is `[ ]`, the target belongs to that stage. Record
  Owning Stage `otel-observability-verify`, Verdict `N/A`, and the reason
  "Observability Verification, later in this plan, runs the service against
  a fixture collector and checks this target". It is never `Unverified` and
  never a failure here. Use the same rule as for a CI obligation that CI
  Pipeline owns. This is an exception to the rule that a deferred check
  stays `Unverified` (Step 9, item 4) and to the rule that an applicable target
  never uses `N/A` (Step 8): record `N/A` with this reason.
- When the plan does not run `otel-observability-verify` (it is not listed,
  or its checkbox is `[S]`), the normal rules apply: the target is
  `Unverified`. Say in the summary that adding Observability Verification to
  the plan closes it.

Only the targets that need an exported signal move, and only for HTTP
journeys: the verify tool sends HTTP requests. A target of a journey that is
not HTTP (a message topic or a scheduled job) stays here, under the normal
rules. Unit tests and
integration tests of the instrumentation (for example with an in-memory span
exporter) are Build and Test's own targets: run them here and give their
verdicts here.

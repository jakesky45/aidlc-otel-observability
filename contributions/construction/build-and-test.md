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

### Step 1b (otel-observability): Targets that later stages own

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

#### Operational targets

Some targets need a running environment and real traffic over time, and no
build or test run here can measure them. A target from any source of Step 1
is an operational target when it is one of these:

- an SLI target, for example "99.5 % of requests without a 5xx over 30
  days";
- a target measured over a window of real traffic, for example a p95 over 1
  hour, or a p95 compared with an earlier release;
- a property of an alarm or an SLO rule that reads a metric of the
  contract's **Signals** section, for example "the alarm fires within 5
  minutes of the first refusal". The rule exists only after Observability
  Setup writes it.

An operational target goes to Observability Setup, also when it reads an
exported metric. Observability Verification checks only that the metric is
exported. When a requirement asks for both, record two rows: `<ID>-SIGNAL`
for the export (Owning Stage `otel-observability-verify`, as above) and
`<ID>-VALUE` for the target.

- When the plan runs `performance-validation`, a latency or load target
  stays under Step 9, item 4: that stage owns it, and the next bullets do
  not apply to it.
- When `aidlc-state.md` lists `observability-setup` as an `EXECUTE` stage
  whose checkbox is `[ ]`, record Owning Stage `observability-setup`,
  Verdict `N/A`, and the reason "Observability Setup, later in this plan,
  writes the rule that measures this target and gives it a verdict". It is
  never `Unverified` and never a failure here. This is an exception to Step
  9, item 4, and to Step 8, as for the targets above. It does not lower the
  target: the target and its window stay as they are. Name each of these
  targets in the summary, under "Targets that Observability Setup owns".
- When the plan does not run `observability-setup` (it is not listed, or its
  checkbox is `[S]`), the normal rules apply: the target is `Unverified`.
  Say in the summary that adding Observability Setup to the plan closes it.

Only operational targets move. A target that a test here can measure stays
here, for example a unit test of an alarm rule that the build runs, or a
latency target that a performance test in this plan measures.

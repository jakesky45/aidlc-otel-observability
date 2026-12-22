# What you get, and how to run it

This guide shows what each stage writes when the plugin is installed, who
uses each file, and how to run the checks again. The examples are from a
real run: a parking-permits service on Spring Boot with the Java agent.

AI-DLC's records go under `aidlc/spaces/default/intents/<intent>/`. Code and
configuration go into the repository itself.

## 1. The contract (NFR Requirements)

File: `construction/<unit>/nfr-requirements/otel-observability-contract.md`,
one for each unit.

The contract says what the service promises to send: its identity, the
journeys, the signals of each journey, the alerting counters and the SLIs.
You read it and approve it at the NFR Requirements gate. Values that the
stage proposes are marked `proposed` until you confirm them.

An extract:

```text
## Journeys
J1  Apply for a permit   POST /v1/permits   traced
J2  Health probe         GET /health        not traced
J3  List my permits      GET /v1/permits    traced

## Signals, J1
Alerting counter (exported from start-up, at 0): parking.permit.refusals,
with one attribute, reason=car_park_full. It increases by one only on
409 CAR_PARK_FULL. Read by the facilities refusal alarm.
```

Who uses it: the developers, the platform team (what the collector
receives), and whoever builds the dashboards.

## 2. Instrumented code (Code Generation)

Files: in the repository. You get:

- the Java agent or the Spring Boot starter, set up and pinned
- a span for each traced journey, and none for the health probe
- the alerting counters, sent at 0 from startup
- log records as JSON, with the trace id and the journey's fields
- no value that the contract keeps out of telemetry, in any signal
- unit tests for the counters and the log fields

The code summary of each unit says which way it instruments the service,
and why.

## 3. The proof (Observability Verification)

Files: `construction/otel-observability-verify/`.

- `otel-observability-verification.md`: the report. PASS or FAIL, each
  check, and a verdict for each target that Build and Test handed to it.
- `otel-observability-evidence.json`: the same result, for machines. The
  sensor `otel-contract-signals` reads it.
- `otel-observability-verify-plan.json`: the journeys that the stage ran.
- `otel-observability-verify-run/captured.jsonl`: everything that the
  service sent to the fixture collector.

An extract of a report:

```text
PASS. 22 of 22 required checks passed, 0 failed.

J1-grant.span             PASS  SERVER span "POST /v1/permits" found in this journey's trace
J1-grant.log_attributes   PASS  a log record carries event, outcome, permit_id, staff_id, date
J2.no_span                PASS  no SERVER span under /health
metric.parking.permit.refusals.series
                          PASS  before the first journey: reason=car_park_full at 0
export.no_forbidden_values
                          PASS  none of the 2 values appears in any span, metric,
                                exemplar or log record
```

A journey that is not HTTP, for example a nightly job, is listed under the
report's gaps. The report says where each of its signals is proved instead
(the build's tests on in-memory exporters) and what can only be seen after
the first real run.

Who uses it: the reviewer of the pull request, and anyone who asks "is it
instrumented?"

## 4. The operations package (Observability Setup)

Observability Setup is a core AI-DLC stage. Keep it in your plan to get
this package. It asks which backend you use (for example Amazon CloudWatch,
or Amazon Managed Service for Prometheus with Grafana) and writes for it.
The plugin checks every name, bucket and threshold against the contract.

Files: `operation/observability-setup/`, and alarm rules in the repository.

- `alarms.md`: each alarm, what it reads, what a window with no data means,
  who it reaches, and a runbook pointer.
- Alarm rules as files, for example `monitoring/alerts/*.rules.yaml`, with
  their own tests. The build runs the tests.
- `slo-config.md`: the SLOs, the error budgets, the burn-rate rules, and a
  verdict (`Met`, `Not Met` or `Unverified`) for each target that Build and
  Test handed to it. A target that needs a deployed environment stays
  `Unverified` until one exists.
- `dashboards.md`: the dashboard design. Each panel has its query, and the
  file says what the dashboard must never show.
- `log-queries.md`: saved log queries, the log fields and the retention.
- `tracing-config.md`: what the platform's collector must do.
- `anomaly-config.md`: where anomaly detection helps, and where a fixed
  threshold is better.

An extract of a dashboard design:

```text
1  Request rate per journey   sum by (http_route, http_request_method)
                              (rate(http_server_request_duration_seconds_count[5m]))
3  p95 latency per journey    two lines, with fixed lines at 0.25 s and 0.5 s (SLO)
4  Refusals: car park full    sum(increase(parking_permit_refusals_total
                              {reason="car_park_full"}[5m]))
What the dashboard never shows: no staff ID, permit ID or request body.
```

**Dashboards are a design until you deploy.** When the plan skips
Environment Provisioning, the dashboard is a list of panels and queries,
ready to build. With Environment Provisioning in the plan, AI-DLC builds it
as infrastructure code. The alarm rules are real files in both cases.

Who uses it: the on-call team (alarms, runbook pointers, dashboard) and the
platform team (`tracing-config.md`).

## How to run it

### Normally

You run nothing extra. Run AI-DLC as usual, for example
`/aidlc feature: ...`, and approve each gate. The plugin's work happens
inside the stages.

### Run the verification again after a change

```text
/aidlc --stage otel-observability-verify
```

It builds a new plan from the contract, runs the service again, and writes
a new report. It takes about 5 minutes.

### Run the verification without AI-DLC

For example in CI, with the plan that the stage wrote:

```bash
bun .claude/tools/otel-observability-verify.ts \
  --plan <intent>/construction/otel-observability-verify/otel-observability-verify-plan.json \
  --out evidence.json
```

Build the service before you run it. The tool prints PASS or FAIL and
writes `"pass": true` or `false` in the evidence file. It exits 0 in both
cases, so that the stage can write its report. In CI, fail the job on the
file, for example with `jq -e .pass evidence.json`.

### Check that every handed target has a verdict

```bash
bun .claude/tools/otel-observability-targets.ts --record <intent> --stage observability-setup
bun .claude/tools/otel-observability-targets.ts --record <intent> --stage otel-observability-verify
```

`<intent>` is the intent's record folder,
`aidlc/spaces/default/intents/<intent>`.

## When you deploy

Nothing from the plugin goes to production. The service needs:

- `OTEL_EXPORTER_OTLP_ENDPOINT`: the address of the platform's collector
- `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`: the identity in the
  contract
- on the Java agent path, the agent at the version that the build pins

The contract's Service Identity and Telemetry Interface sections list them.

## What it costs

In a run of 4 units that cost USD 87.04, the plugin's own stage,
Observability Verification, cost USD 3.19 (about 4 %). Observability Setup,
the core stage that writes the operations package, cost USD 6.23. The steps
that the plugin adds to other stages cost a little more.
[readiness.md](readiness.md) gives the cost of each run.

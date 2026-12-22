---
slug: otel-observability-verify
number: 3.65
name: Observability Verification
plugin: otel-observability
phase: construction
execution: CONDITIONAL
condition: Execute once after build-and-test when at least one unit of work has an otel-observability-contract. Skip when no unit has one.
lead_agent: aidlc-quality-agent
support_agents: []
mode: inline
produces:
  - otel-observability-verification
consumes:
  - artifact: otel-observability-contract
    required: false
  - artifact: code-summary
    required: false
  - artifact: build-and-test-summary
    required: false
requires_stage:
  - build-and-test
sensors:
  - required-sections
  - otel-contract-signals
scopes:
  - enterprise
  - feature
  - mvp
  - classic
  - workshop
ars:
  targets: [ve]
  cost: 2
inputs: The otel-observability-contract of each service unit, the code summary (run settings), and the built application
outputs: otel-observability-verification.md, otel-observability-evidence.json, otel-observability-verify-plan.json (under this stage's record dir, engine-resolved)
---

# Observability Verification

MANDATORY: Follow stage-protocol.md for approval gates, question format, and completion messages.

Runs the built service against the plugin's fixture collector and proves
that it meets its observability contract: the service identity and the
instrumentation that sent the telemetry, the entry span of each journey in
that journey's own trace, untraced paths, the declared metrics, the alerting
series at 0 before the first journey, trace ids and fields on log records,
and on the Java agent path the contents of the application jar.

The fixture collector is a test fixture of this plugin (the core `otelcol`
distribution at a pinned version, checked against its published SHA-256).
It is not the platform's collector. This stage checks only the service's
Telemetry Interface: OTLP to the endpoint in `OTEL_EXPORTER_OTLP_ENDPOINT`.

## Steps

### Step 1: Load Prior Context

For each unit of work that has `otel-observability-contract.md` (under
`<record>/construction/{unit-name}/nfr-requirements/`), read the contract and
the unit's `code-summary.md`. Its Telemetry section gives the run settings,
the local start command (without the agent), the application jar and, with
the Java agent, the agent version and the extension jars. Never take the
start command from the Dockerfile or a start script: they can attach the
agent a second time. In the build-and-test summary's Target Verification Matrix, list the targets whose Owning
Stage is `otel-observability-verify`. This stage gives their verdicts.

### Step 2: Write the Verify Plan

Write `otel-observability-verify-plan.json` to this stage's record dir. One
plan covers one service. For several services, write one plan each, named
`otel-observability-verify-plan-<service>.json`, and run each with its own
evidence file, `otel-observability-evidence-<service>.json`.

```json
{
  "service": { "name": "<service.name from the contract>", "namespace": "<service.namespace>" },
  "start": {
    "command": "<the local start command from the code summary, without the agent>",
    "cwd": "<the workspace root, absolute>",
    "env": { "OTEL_SERVICE_NAME": "...", "OTEL_RESOURCE_ATTRIBUTES": "...", "SERVER_PORT": "<a free port>" },
    "base_url": "http://127.0.0.1:<that port>",
    "ready_path": "<the readiness path>",
    "java_agent": { "version": "<the agent version the run configuration pins>", "extensions": ["<agent extension jar the build makes>"] },
    "artifact": "<the application jar, on the agent path>"
  },
  "journeys": [
    { "id": "J1", "name": "...", "request": { "method": "POST", "path": "/orders", "body": {} },
      "capture": { "order_id": "id" },
      "expect": { "span_name": "POST /orders", "status": 201, "log_correlated": true, "log_attributes": ["outcome"] } },
    { "id": "J2", "name": "...", "request": { "method": "GET", "path": "/orders/{{order_id}}" },
      "expect": { "span_name": "GET /orders/{id}", "status": 200 } },
    { "id": "J3", "name": "health probe", "request": { "method": "GET", "path": "/actuator/health" },
      "expect": { "no_span_path_prefix": "/actuator/health", "status": 200 } }
  ],
  "metrics": ["http.server.request.duration", "orders.rejected"],
  "metrics_optional": [],
  "series": [{ "metric": "orders.rejected", "attribute": "reason", "values": ["store_full"] }],
  "logs": { "require_trace_id": true }
}
```

Rules:
- Give `start.java_agent` only when the service runs with the OpenTelemetry
  Java agent. Its `version` is the agent version that the run configuration
  pins (for example the `ADD` line of the Dockerfile). Its `extensions` are
  the agent extension jars that the build makes (for example the health
  sampler), relative to `cwd`; build them before the run. Do not write
  `-javaagent` or `-Dotel.javaagent.extensions` into `start.command`: the
  tool gets that agent version from Maven Central, checks its SHA-256 and
  attaches it with `JAVA_TOOL_OPTIONS`. The check `identity.instrumentation`
  then proves that all telemetry came from the agent at that version, and
  from nothing else. Leave `java_agent` out for the Spring Boot starter.
- On the Java agent path, also give `start.artifact`: the application jar,
  relative to `cwd`. The check `artifact.no_sdk` fails when the jar holds an
  OpenTelemetry SDK jar or the extension's `META-INF/services` file.
- Put in `start.env` only the settings the run configuration gives the
  service (for example `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, and
  the log capture setting). The tool sets the OTLP endpoint, the protocol
  and the exporters itself, and it refuses a plan that sets them. It does
  not pass on `OTEL_*` variables from its own environment.
- Set `start.ready_timeout_seconds` when the service needs more than 60
  seconds to start. Use `request.headers` for a header that the request
  needs (for example a test token).
- Add one journey for each HTTP journey in the contract that the built code
  has. Use one valid request, from the functional design and the contract
  summary. `expect.span_name` is the entry span name from the contract. The
  tool sends each request with a trace of its own (a W3C `traceparent`
  header) and checks the journey's spans and logs in that trace only, so
  several journeys can share a span name (for example a success and a
  refusal on `POST /orders`). A journey that is not HTTP (a message topic
  or a scheduled job) cannot be run by the tool: list it under `## Gaps`.
- Make each journey a real success. When a request needs a value from an
  earlier response (for example the id of the order J1 created), capture it
  with `"capture": { "<name>": "<dot path>" }` and use `{{<name>}}` in the
  later `path` or `body`. Order the journeys so that each capture comes first.
- When the contract says the journey writes a log line, set
  `"log_correlated": true`. The check then needs a log record with the trace
  id of that journey's own span, not just any trace id. When the contract
  says "none per call" (usual for a read or a probe), leave it out: the
  service is right not to log there.
- When the contract's **Log fields** name keys for that log line (for
  example `outcome` and `reason`), add them as
  `"log_attributes": ["outcome", "reason"]`, with the keys the contract
  names, not the keys the code happens to write. The check `<journey>.log_attributes` needs one log record
  with the journey's trace id that carries every key. Do not list a field
  the contract does not name.
- For a journey the contract says is not traced (for example health
  probes), give its request (for example `GET /actuator/health`) and
  `"expect": { "no_span_path_prefix": "<path>", "status": 200 }`, with no
  `span_name`.
- Set `"logs": { "require_trace_id": true }` for a service that logs.
- `metrics` lists the metrics that the journeys exercise, and always
  `http.server.request.duration` for an HTTP service. An OpenTelemetry
  counter is exported only after its first measurement, so a counter that
  the contract does not mark alerting, and that changes only on a path no
  journey takes (for example a cache-eviction counter), goes in
  `metrics_optional`. It is then reported, not failed. Do not add code to
  the service only to make a metric appear.
- A metric that the contract marks **alerting** always goes in `metrics`,
  never in `metrics_optional`. The contract requires it from startup, so a
  clean run must export it.
- For each alerting counter that the contract gives attribute values for,
  add one `series` entry: the metric, the attribute and every value the
  contract names. The tool reads the telemetry exported after the service
  is ready and before the first journey. The check `metric.<name>.series`
  passes only when that has a series at 0 for each value, which proves the
  add(0) at startup. Do not read the captured file by hand for this.
- When the contract or a requirement says a value must not be in telemetry
  (for example a person's id, a query string or a token), add a journey
  that sends a test value in that place (for example
  `GET /v1/permits?staffId=verify-b`, or the identity header), and list
  each such value in `"forbidden_values"`. Use at least 6 characters, and
  only letters, digits, `.`, `_` and `-`, so that no encoding changes the
  value on the way. The check
  `export.no_forbidden_values` fails when a value appears anywhere in the
  export: a span, a metric attribute, an exemplar or a log record. It names
  each place. Do not search the captured file by hand instead.
- Never weaken an expectation to make a check pass.

### Step 3: Run the Verification

Run, from the workspace root:

`bun {{HARNESS_DIR}}/tools/otel-observability-verify.ts --plan <record dir>/otel-observability-verify-plan.json --out <record dir>/otel-observability-evidence.json`

For several services, run it once for each plan, with
`--out <record dir>/otel-observability-evidence-<service>.json`.

The first run downloads the fixture collector (about 45 MB), and for the
Java agent path the agent (about 25 MB), to
`~/.cache/aidlc-otel-observability/`. The tool prints one line for each
check and writes the evidence file. Its logs, the captured telemetry and
the telemetry exported before the first journey (`at-start.jsonl`) are in
the run directory beside the evidence (`otel-observability-verify-run/`, or
`otel-observability-evidence-<service>-run/`).

If the tool cannot run (the plan is not valid, no network for the first
download, the service does not start, a port is in use), it writes a failed
evidence file with the check `run.error`. Say why and stop. Do not report a
pass.

### Step 4: Write the Verification Report

Write `otel-observability-verification.md` to this stage's record dir, with
these sections:

- `## Result`: PASS or FAIL, the number of failed required checks, and the
  number of `Not Met` and `Unverified` targets. The result is PASS only when
  every required check passes and every target in `## Targets` is `Met`. A
  target that only real traffic over a window can prove does not belong to
  this stage: give it `Unverified`, and the result is FAIL. With several
  services, give the result of each; the stage passes only when every
  service passes.
- `## Fixture Collector`: distribution, version and SHA-256 from the evidence.
- `## Checks`: each check, its result and its detail, grouped by journey,
  then metrics, then service identity, then logs.
- `## Targets`: each Build and Test target whose Owning Stage is
  `otel-observability-verify`, with its target ID, the checks that prove it,
  and exactly one verdict: `Met` when all those checks pass, `Not Met` when
  one fails, `Unverified` when no check proves it or its only check was not
  observed. A `Not Met` or an `Unverified` target makes the result FAIL.
  Write "none" when Build and Test gave this stage no targets. Then run
  `bun {{HARNESS_DIR}}/tools/otel-observability-targets.ts --record <record> --stage otel-observability-verify`,
  where `<record>` is the intent's record root (the directory that holds
  `construction/`), not this stage's record dir,
  from the workspace root. It names each target of the matrix that has no
  line, or no verdict, in `## Targets`. Add each one, and run it again until
  it passes.
- `## Gaps`: each failed or not-observed check, what it means, and the
  stage that should fix it (usually Code Generation). Do not change the code
  in this stage.

### Step 5: Open the Approval Gate

Run `{{INVOKE}} engine orchestrate report --stage otel-observability-verify --result awaiting-approval`.

### Step 6: Present Completion & Request Approval

Completion emoji: :satellite:
Review path: this stage's engine-resolved record dir.
Standard 2-option approval (Approve / Request Changes).
STOP for the human response. Report Approve with
`--result approved --user-input '<exact choice>'`; report
Request Changes with `--result rejected --user-input '<feedback>'`, revise the
artifacts, then report `--result revised` before re-presenting.

## Sensors

`required-sections` checks the report's sections. `otel-contract-signals`
(advisory) reads every `otel-observability-evidence*.json` and reports each
failed required check. A team can make it a gate.

## Learn

While running this stage, record observations in the engine-created
`<record>/<phase>/<stage>/memory.md`. Treat it as an output-only target:
never read, probe, create, or initialize it. Follow the active harness's
diary-write discipline when inserting entries under Interpretations,
Deviations, Tradeoffs, and Open questions, each with an ISO 8601 timestamp.

Stage files are immutable framework artefacts — the ritual writes into the
harness, not into this file.

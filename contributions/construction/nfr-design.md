---
target: nfr-design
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

### Step 1b (otel-observability): How the telemetry is tested

Do this step for each unit of work that has `otel-observability-contract.md`
in `<record>/construction/{unit-name}/nfr-requirements/`. Use it when you
write the design questions and the design for testing the telemetry.

The telemetry is tested in two places. Do not ask a question that moves work
from one to the other.

- **Observability Verification** (`otel-observability-verify`) runs the built
  service against the plugin's fixture collector, a real collector at a
  pinned version. It owns each criterion that needs telemetry to be exported
  over OTLP: the service identity, the entry span of each journey, the
  exported metrics with their attributes, trace ids on log records, and an
  endpoint taken from `OTEL_EXPORTER_OTLP_ENDPOINT`.
- **The build's tests** own the code's own telemetry logic. Use
  `opentelemetry-sdk-testing` (`OpenTelemetryExtension` for JUnit 5) and its
  in-memory exporters. For behaviour when the collector is down or comes
  back, use a test exporter that fails and then recovers: an OpenTelemetry
  export runs in the background, and a cumulative counter keeps its total,
  so no network is needed to prove that requests are not affected and that
  the next export carries the full total.

Do not design an OTLP receiver, a stand-in collector or a collector container
inside the test suite. It repeats Observability Verification with a weaker
stand-in, and with the Java agent the build's tests do not run the agent, so
they cannot see its spans.

Read the instrumentation approach in `tech-stack-decisions.md` (the Java
agent or the Spring Boot starter) before you give owners: with the starter,
the build's tests can also see the entry spans.

In `observability-design.md`, give each telemetry acceptance criterion its
owner: Observability Verification or the build's tests. Give Observability
Verification only criteria that its verify plan can state: the service
identity, entry spans, untraced paths, metric names, alerting series at 0,
log trace ids and log fields, and the application jar on the agent path.
Give any other telemetry criterion to the build's tests.

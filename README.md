# otel-observability

An [AI-DLC](https://github.com/awslabs/aidlc-workflows) plugin. It makes the
services that AI-DLC builds observable with OpenTelemetry from the first
commit. Java first.

This plugin follows the idea in
[RFC #3343](https://github.com/awslabs/aidlc-workflows/issues/3343):
observability is a contract that a person confirms, and the later stages build
from it.

## What it does

1. **NFR Requirements** writes `otel-observability-contract.md` for each
   service unit. The contract gives the service identity, the user journeys,
   the telemetry interface (OTLP, endpoint from the environment, semantic
   conventions), the signals for each journey and a RED baseline (rate,
   errors, duration) for the service level indicators. The person confirms the journeys and the
   targets.
2. **Code Generation** reads the contract and the observability design, adds
   a plan step **Instrument with OpenTelemetry**, and gives the developer the
   instrumentation rules:
   - only the OpenTelemetry API and SDK, no vendor SDK
   - OTLP to a collector, with the endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT`
   - Java: the approach the NFR design chose; if none, the OpenTelemetry Java
     agent (the Spring Boot starter only for a named reason, such as a native
     image); `@WithSpan` and a `Meter` for journey steps and business metrics;
     JSON logs with `trace_id` and `span_id`
   - unit tests for the manual spans and metrics, with
     `opentelemetry-sdk-testing`

3. **Observability Verification** (a new stage, after Build and Test) runs
   the built service against a fixture collector and proves the contract:
   the service identity and the instrumentation that sent the telemetry,
   the entry span of each journey, no span for a journey that is not
   traced (for example the health probe), the declared metrics, a series
   in the first export for each value of an alerting counter (add(0) at
   startup), and log records that carry the trace id of their journey. For
   the Java agent path, the tool attaches the agent version that the run
   configuration pins. It writes
   `otel-observability-evidence.json`. The advisory sensor
   `otel-contract-signals` reports each failed check; a team can make it a
   gate.

Core AI-DLC does not do step 2 today: `code-generation` does not read
`observability-design`. This plugin adds that input.

The contract names no vendor and no backend. It states only the interface
the service gives to the platform. The real collector belongs to the
platform and is not a requirement of the service. Observability
Verification uses a collector that this plugin supplies as a test fixture.

## The fixture collector

The verify tool uses the core `otelcol` distribution at a pinned version
(`PINNED_COLLECTOR_VERSION` in `tools/otel-observability-verify.ts`, now
0.167.0). It downloads the release for your OS and CPU once, checks it
against the published SHA-256, and keeps it in
`~/.cache/aidlc-otel-observability/`. The config is fixed: an OTLP/HTTP
receiver on a free local port, and the file exporter writing JSON. The
service gets the standard `OTEL_*` variables, so the check tests only the
Telemetry Interface.

This collector is not the platform's collector and is not a requirement of
the service. Move the pinned version on with a plugin release, after the
tests pass on it.

## Well-Architected references

Each contract section follows best practices of the AWS Well-Architected
Framework. The IDs are from the current Framework (checked 17 Dec 2026).
Step 5b of NFR Requirements gives the same IDs.

- Service Identity:
  - [FND03-BP01 Define observability standards and policies](https://docs.aws.amazon.com/wellarchitected/latest/framework/fnd03-bp01.html)
- Telemetry Interface:
  - [FND03-BP01 Define observability standards and policies](https://docs.aws.amazon.com/wellarchitected/latest/framework/fnd03-bp01.html)
  - [FND03-BP02 Establish central, cross-account observability capabilities](https://docs.aws.amazon.com/wellarchitected/latest/framework/fnd03-bp02.html)
- Signals: spans:
  - [OPS01-BP01 Develop application telemetry](https://docs.aws.amazon.com/wellarchitected/latest/framework/ops01-bp01.html)
  - [OPS01-BP03 Develop dependency telemetry](https://docs.aws.amazon.com/wellarchitected/latest/framework/ops01-bp03.html)
  - [OPS01-BP04 Develop distributed tracing](https://docs.aws.amazon.com/wellarchitected/latest/framework/ops01-bp04.html)
- Signals: metrics and traces:
  - [REL06-BP02 Define and calculate metrics](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel06-bp02.html)
  - [REL06-BP07 Monitor end-to-end tracing of requests through your system](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel06-bp07.html)
- Signals: alerting metrics:
  - [OPS06-BP01 Create actionable alerts](https://docs.aws.amazon.com/wellarchitected/latest/framework/ops06-bp01.html)
  - [REL06-BP03 Send notifications with real-time processing and alarming](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel06-bp03.html)
- Service Level Indicators:
  - [OPS02-BP01 Develop key performance indicators](https://docs.aws.amazon.com/wellarchitected/latest/framework/ops02-bp01.html)
  - [PERF01-BP03 Derive and establish KPIs that validate adherence to your performance requirements](https://docs.aws.amazon.com/wellarchitected/latest/framework/perf01-bp03.html)
  - [REL11-BP07 Architect your product to meet availability targets and uptime service level agreements (SLAs)](https://docs.aws.amazon.com/wellarchitected/latest/framework/rel11-bp07.html)

## Layout

```text
.aidlc-plugin/plugin.json                        # manifest
contributions/construction/nfr-requirements.md   # Step 5b: write the contract
contributions/construction/nfr-design.md         # Step 1b: who tests the telemetry
contributions/construction/infrastructure-design.md # Step 5b: mark alerting metrics
contributions/construction/code-generation.md    # Step 1b: read it; Step 4b: instrument
contributions/construction/build-and-test.md     # Step 1b: OTLP targets go to verification
stages/construction/otel-observability-verify.md # the verification stage
sensors/aidlc-otel-contract-signals.md           # advisory sensor manifest
tools/otel-observability-verify.ts               # fixture collector + checks
tools/aidlc-sensor-otel-contract-signals.ts      # the sensor script
memory/templates/otel-observability-contract.md  # the contract's sections
memory/templates/otel-observability-verification.md
tests/verify.test.ts                             # unit tests (no collector needed)
```

## Supported AI-DLC versions

AI-DLC 2.12.0 or later (`core@>=2.12.0` in the manifest). CI tests each
push and each night against the latest AI-DLC release and the one before it.

## Build and test

You need [Bun](https://bun.sh) and a local build of AI-DLC
(`bun scripts/package.ts` in a clone of aidlc-workflows). Set `TOOLS` to its
tools directory, for example `../aidlc-workflows/dist/claude/.claude/tools`.

```bash
bun test tests/
bun $TOOLS/aidlc-plugin-validate.ts .
bun $TOOLS/aidlc-plugin-build.ts . claude
bun $TOOLS/aidlc-plugin-test.ts . --install <project-with-aidlc> --harness claude
```

The test composes the plugin into a copy of the project. It does not change
the project.

The negative test proves that the verify tool's checks catch faults. It
needs Java 21 and Maven, and it downloads the fixture collector on its first
run:

```bash
(cd tests/fixtures && mvn -B package -DskipTests && mvn -B package -DskipTests -Pagent)
bun tests/e2e/negative.ts
```

The matrix runs the same cases many times, across collector and
instrumentation versions, and logs every result. Leave it running, then read
the summary:

```bash
caffeinate -i bun tests/e2e/matrix.ts --rounds 50
bun tests/e2e/matrix.ts --summary
```

`docs/readiness.md` lists what must be true before 1.0.

## Not done yet

- Dashboards and alarms made from the contract at Observability Setup.
- Other runners (a container, a microVM, Lambda). The tool runs the service
  as a local process today.
- Languages other than Java, tested.

# otel-observability

An [AI-DLC](https://github.com/awslabs/aidlc-workflows) plugin. It makes the
services that AI-DLC builds observable with OpenTelemetry from the first
commit. Java first.

This plugin follows the idea in
[RFC #3343](https://github.com/awslabs/aidlc-workflows/issues/3343):
observability is a contract that a person confirms, and the later stages build
from it.

## What is tested

- **Java, on Spring Boot**, with the OpenTelemetry Java agent or the
  OpenTelemetry Spring Boot starter. Every real run and every test fixture
  is a Spring Boot service. `docs/readiness.md` gives each run and its
  result.
- **Other Java frameworks** (Quarkus, Micronaut, plain Java) should work on
  the Java agent path, because no agent rule needs Spring. They are not
  tested.
- **Other languages** are not supported yet. Code Generation tells the
  developer to use the OpenTelemetry SDK of that language, and nothing
  more.

## What it does

The plugin adds one step to seven AI-DLC stages, and one new stage.

1. **Domain Design** keeps request counts, errors, durations and health out
   of the domain components: the instrumentation and the framework give them.
2. **NFR Requirements** writes `otel-observability-contract.md` for each
   service unit: the service identity, the telemetry interface (OTLP,
   endpoint from the environment, semantic conventions), the user journeys,
   the signals and log fields of each journey, the alerting counters, and
   RED service level indicators. The person confirms the journeys and the
   targets. It also records the instrumentation approach.
3. **NFR Design** decides who tests each telemetry criterion: Observability
   Verification or the build's tests.
4. **Infrastructure Design** marks the counters that an alarm or an SLO
   reads as alerting, and keeps the SLIs in step with the contract.
5. **Code Generation** adds a plan step **Instrument with OpenTelemetry**
   and gives the developer the rules: the OpenTelemetry API only, no vendor
   SDK; OTLP with the endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT`; for Java,
   the OpenTelemetry Java agent (or the Spring Boot starter for a named
   reason); `add(0)` at startup for each alerting counter; one sampler for
   untraced paths; log fields as key-value pairs; no raw request values in
   telemetry.
6. **Build and Test** hands the targets that need exported telemetry to
   Observability Verification.
7. **Observability Verification** (the new stage, after Build and Test)
   runs the built service against a fixture collector and proves the
   contract. The checks are:
   - the service identity, and on the Java agent path that all telemetry
     came from the pinned agent
   - the HTTP status and the entry span of each journey, in a trace of the
     journey's own
   - no span for a journey that is not traced (for example the health
     probe)
   - the declared metrics, and each value of an alerting counter at 0
     before the first journey
   - log records with the trace id and the log fields of their journey
   - on the Java agent path, no SDK jar and no extension in the application
     jar
   It writes `otel-observability-evidence.json`. The advisory sensor
   `otel-contract-signals` reports each failed check; a team can make it a
   gate.
8. **Observability Setup** checks each alarm, SLO and query against the
   contract: names, availability, latency buckets and missing data.

The plugin also adds rows to `/aidlc --doctor`: the installed files, and the
place of each plugin step in its stage.

Core AI-DLC does not do part of step 5 today: `code-generation` does not
read `observability-design`. This plugin adds that input.

The contract names no vendor and no backend. It states only the interface
the service gives to the platform. The real collector belongs to the
platform and is not a requirement of the service. Observability
Verification uses a collector that this plugin supplies as a test fixture.

## Requirements

- AI-DLC 2.12.0 or later (`core@>=2.12.0` in the manifest), with Claude
  Code. CI tests AI-DLC 2.12.0, on each push and each night.
- [Bun](https://bun.sh) on the `PATH`: the tool and the sensor run with it.
- macOS or Linux, on arm64 or x64. The fixture collector has no build for
  other systems here.
- For Java services: Java and `tar`.
- Network access on the first verification, to github.com for the
  collector (about 45 MB) and to repo1.maven.org for the Java agent (about
  25 MB). Both are checked against their SHA-256 and cached in
  `~/.cache/aidlc-otel-observability/`.
- A free local port for the service under test.

## Install

Build the plugin, then compose it into a project that has AI-DLC:

```bash
git clone https://github.com/jakesky45/aidlc-otel-observability otel-observability
cd otel-observability
bun <aidlc-tools>/aidlc-plugin-build.ts . claude
AIDLC_PLUGIN_ROOT=$PWD/dist/claude AIDLC_PROJECT_DIR=<your-project> AIDLC_HARNESS_DIR=.claude \
  bun dist/claude/hooks/compose.ts
```

`<aidlc-tools>` is the `.claude/tools` directory of an AI-DLC install. Then
run `/aidlc --doctor` in the project: the plugin's rows must all pass.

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
contributions/inception/domain-design.md         # Step 4b: no telemetry components
contributions/construction/nfr-requirements.md   # Step 5b: write the contract
contributions/construction/nfr-design.md         # Step 1b: who tests the telemetry
contributions/construction/infrastructure-design.md # Step 5b: alerting counters, SLIs
contributions/construction/code-generation.md    # Step 1b: read it; 3b: rules; 5b: summary
contributions/construction/build-and-test.md     # Step 1b: targets that later stages own
contributions/operation/observability-setup.md   # Step 3b: rules; 3c: handed targets
stages/construction/otel-observability-verify.md # the verification stage
sensors/aidlc-otel-contract-signals.md           # advisory sensor manifest
tools/otel-observability-verify.ts               # fixture collector + checks
tools/otel-observability-targets.ts              # every handed target has a verdict
tools/aidlc-sensor-otel-contract-signals.ts      # the sensor script
tools/otel-observability-doctor.ts               # rows for /aidlc --doctor
memory/templates/otel-observability-contract.md  # the contract's sections
memory/templates/otel-observability-verification.md
tests/verify.test.ts                             # unit tests of the checks
tests/targets.test.ts                            # unit tests of the targets check
tests/process.test.ts                            # starting and stopping the service
tests/composed.test.ts                           # the plugin composed into AI-DLC
tests/e2e/                                       # negative cases and the matrix
tests/fixtures/                                  # the fixture app and the sampler extension
docs/readiness.md                                # what must be true before 1.0
```

## Build and test

You need [Bun](https://bun.sh) and an AI-DLC install. Set `TOOLS` to its
tools directory, for example `../aidlc-workflows/dist/claude/.claude/tools`.
Build before you test: `tests/composed.test.ts` composes the build into a
copy of AI-DLC, which it finds at `AIDLC_DIST` (default
`../aidlc-workflows/dist/claude`). Without them its tests are skipped; set
`OTEL_PLUGIN_REQUIRE_COMPOSED=1` to make that a failure, as CI does.

```bash
bun $TOOLS/aidlc-plugin-validate.ts .
bun $TOOLS/aidlc-plugin-build.ts . claude
OTEL_PLUGIN_REQUIRE_COMPOSED=1 bun test tests/
bun $TOOLS/aidlc-plugin-test.ts . --install <project-with-aidlc> --harness claude
```

The last command composes the plugin into a copy of the project. It does
not change the project.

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
bun tests/e2e/matrix.ts --rounds 50     # on macOS: caffeinate -i bun ...
bun tests/e2e/matrix.ts --summary
```

`docs/readiness.md` lists what must be true before 1.0.

## Not done yet

- Checks of metric units and instrument types, and of attributes that must
  be absent.
- Journeys that are not HTTP (message topics, scheduled jobs).
- Gradle forms of the build rules.
- Other runners (a container, a microVM, Lambda). The tool runs the service
  as a local process today.
- Java frameworks other than Spring Boot, tested.
- Languages other than Java.

## License

MIT No Attribution (MIT-0), the same as AI-DLC. See `LICENSE`.

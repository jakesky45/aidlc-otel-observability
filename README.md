# otel-observability

[![CI](https://github.com/jakesky45/aidlc-otel-observability/actions/workflows/ci.yml/badge.svg)](https://github.com/jakesky45/aidlc-otel-observability/actions/workflows/ci.yml)

An [AI-DLC](https://github.com/awslabs/aidlc-workflows) plugin. It makes the
services that AI-DLC builds observable with OpenTelemetry from the first
commit, and it proves the result before the work leaves Construction.

Status: 0.2.19, preview. Tested on AI-DLC 2.12.0 with Claude Code, for Java
services on Spring Boot. See [What is tested](#4-what-is-tested).

The plugin follows the idea in
[RFC #3343](https://github.com/awslabs/aidlc-workflows/issues/3343):
observability is a contract that a person confirms, and the later stages build
from it.

## Guides

- [OpenTelemetry basics, for reading your contract](docs/opentelemetry-basics.md):
  for people who do not know OpenTelemetry
- [What you get, and how to run it](docs/what-you-get.md): each file that
  the stages write, who uses it, and how to run the checks again
- [Use the plugin on a service that already exists](docs/existing-services.md)

## 1. What it does

The plugin adds one step to seven AI-DLC stages, and adds one new stage.

```mermaid
flowchart TD
    NR["NFR Requirements<br/>writes the contract for each unit"]
    YOU{{"You confirm the contract at the gate"}}
    ID["Infrastructure Design<br/>marks the counters that alarms read"]
    CG["Code Generation<br/>instruments the code to the contract"]
    BT["Build and Test<br/>hands each target to the stage that can prove it"]
    OV["Observability Verification, new stage<br/>runs the service and proves the contract"]
    OS["Observability Setup<br/>writes alarms and SLOs that match the contract"]
    C[("otel-observability-contract.md")]

    NR --> YOU --> ID --> CG --> BT --> OV --> OS
    NR -. writes .-> C
    C -. read by .-> ID
    C -. read by .-> CG
    C -. read by .-> OV
    C -. read by .-> OS

    classDef newstage fill:#e8f1e4,stroke:#5b8c4a,stroke-width:2px,color:#1f2937
    classDef person fill:#fde9dc,stroke:#c9703f,color:#1f2937
    class OV newstage
    class YOU person
```

Domain Design and NFR Design also get a small step each. The list below
gives every step.

### Existing stages it modifies

- **Domain Design** keeps request counts, errors, durations and health out
  of the domain components: the instrumentation and the framework give them.
- **NFR Requirements** writes `otel-observability-contract.md` for each
  service unit: the service identity, the telemetry interface (OTLP,
  endpoint from the environment, semantic conventions), the user journeys,
  the signals and log fields of each journey, the alerting counters, and
  RED service level indicators. The person confirms the journeys and the
  targets. It also records the instrumentation approach.
- **NFR Design** decides who tests each telemetry criterion: Observability
  Verification or the build's tests.
- **Infrastructure Design** marks the counters that an alarm or an SLO
  reads as alerting, and keeps the SLIs in step with the contract.
- **Code Generation** reads the contract and the observability design, adds
  a plan step **Instrument with OpenTelemetry**, and gives the developer the
  rules:
  - the OpenTelemetry API only, no vendor SDK
  - OTLP, with the endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT`
  - for Java, the OpenTelemetry Java agent, or the Spring Boot starter for a
    named reason
  - `add(0)` at startup for each alerting counter
  - one sampler for untraced paths, such as the health probe
  - log fields as key-value pairs
  - no raw request values in any signal, exemplars included
- **Build and Test** hands the targets that need exported telemetry to
  Observability Verification, and the operational targets to Observability
  Setup, so that none is left without an owner.
- **Observability Setup** checks each alarm, SLO and query against the
  contract (names, availability, latency buckets, missing data), and gives
  a verdict for each target that Build and Test handed to it.

Core AI-DLC's Code Generation does not read `observability-design` today.
This plugin adds that input.

### New stage it adds

**Observability Verification** (`otel-observability-verify`, Construction,
after Build and Test). It runs once, when at least one unit has a contract,
in the `enterprise`, `feature`, `mvp`, `classic` and `workshop` scopes. It
starts the built service against a fixture OpenTelemetry Collector, runs
each journey, and proves the contract from what the service exports:

- the service identity, and on the Java agent path that all telemetry came
  from the pinned agent
- the HTTP status and the entry span of each journey, in a trace of the
  journey's own
- no span for a journey that is not traced
- the declared metrics, and each value of an alerting counter at 0 before
  the first journey
- log records with the trace id and the log fields of their journey
- no forbidden value (for example a staff ID that the contract keeps out of
  telemetry) in any span, metric, exemplar or log record
- on the Java agent path, no SDK jar and no extension in the application
  jar

It writes `otel-observability-evidence.json` and a report with a verdict
for each target that Build and Test handed to it. The advisory sensor
`otel-contract-signals` reports each failed check; a team can make it a
gate. A journey that is not HTTP (a message topic or a scheduled job) is
listed under the report's gaps, and its targets stay with Build and Test.

The contract names no vendor and no backend. It states only the interface
that the service gives to the platform. The real collector belongs to the
platform and is not a requirement of the service.

## 2. Install

From 1.0, install the plugin through Claude Code's plugin store:

```text
/plugin marketplace add jakesky45/aidlc-otel-observability
/plugin install otel-observability@jakesky45-plugins
```

Then start a new Claude Code session in a project that has AI-DLC. The
plugin's SessionStart hook composes it into the project. Run
`/aidlc --doctor`: the plugin's rows must all pass.

If your organisation sets `strictKnownMarketplaces`, an administrator must
allow the `jakesky45-plugins` catalogue first.

Before 1.0, build the plugin and compose it by hand, as
[docs/development.md](docs/development.md) shows.

## 3. Use it

Run AI-DLC as usual, for example `/aidlc feature: ...`. You do nothing
different. What you see:

- At the **NFR Requirements** gate, you review and confirm the contract:
  the journeys, the signals and the SLI targets. The proposed values are
  marked `proposed` until you confirm them.
- At the **Observability Verification** gate, you get PASS or FAIL, with
  each check and the place in the export of each failure. On FAIL, you
  choose as at any gate: request changes, or approve with the gap
  recorded.
- At the **Observability Setup** gate, each handed target has `Met`,
  `Not Met` or `Unverified`. A target that needs a deployed environment
  stays `Unverified` until one exists.

To turn the plugin off for a project, run `aidlc engine plugin select`
with the list of plugins you want, without `otel-observability`;
`aidlc engine plugin select aidlc` keeps core AI-DLC only.
`aidlc engine plugin list` shows what is installed. The plugin's files stay
installed, so you can select it again.

## 4. What is tested

- **Java, on Spring Boot**, with the OpenTelemetry Java agent or the
  OpenTelemetry Spring Boot starter, built with Maven or Gradle. Every real
  run and every test fixture is a Spring Boot service. The runs cover:
  - new services (`mvp` scope) and existing services (`feature` scope)
  - HTTP journeys, an untraced health probe, and a scheduled job
  - PostgreSQL, with its client spans
  - alarms and SLOs written for Amazon Managed Service for Prometheus and
    for Amazon CloudWatch
  - values that must stay out of telemetry, in headers and in query strings

  The last two runs, on 0.2.19, were clean: no hand fix, no plugin change,
  and no stop caused by the plugin.
- **Other Java frameworks** (Quarkus, Micronaut, plain Java) should work on
  the Java agent path, because no agent rule needs Spring. They are not
  tested.
- **Other languages** are not supported yet. Code Generation tells the
  developer to use the OpenTelemetry SDK of that language, and nothing
  more.

[docs/readiness.md](docs/readiness.md) gives each real AI-DLC run, from
intent to verified code, and its result. The
[CHANGELOG](CHANGELOG.md) gives each gap that a run found, and its fix.

## 5. Requirements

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

## 6. The fixture collector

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

## 7. Well-Architected references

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

## 8. Not done yet

- Checks of metric units and instrument types, and of attributes that must
  be absent.
- Verification of journeys that are not HTTP. The stage lists them as gaps,
  and Build and Test proves their signals on in-memory exporters (tested
  with a scheduled job).
- Other runners (a container, a microVM, Lambda). The tool runs the service
  as a local process today.
- Java frameworks other than Spring Boot, tested.
- Languages other than Java.
- Builds for Codex and Kiro. AI-DLC supports them; this plugin is tested on
  Claude Code only.

## 9. Develop

[docs/development.md](docs/development.md) gives the layout, how to build
and test the plugin, the negative cases and the matrix.

## License

MIT No Attribution (MIT-0), the same as AI-DLC. See [LICENSE](LICENSE).

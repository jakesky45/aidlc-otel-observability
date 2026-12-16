# otel-observability

An [AI-DLC](https://github.com/awslabs/aidlc-workflows) plugin. It makes the
services that AI-DLC builds observable with OpenTelemetry from the first
commit. Java first.

This plugin follows the idea in
[RFC #3343](https://github.com/awslabs/aidlc-workflows/issues/3343):
observability is a contract that a person confirms, and the later stages build
from it. Version 0.1 does only the first part.

## What it does (0.1)

1. **NFR Requirements** writes `otel-observability-contract.md` for each
   service unit. The contract gives the service identity, the user journeys,
   the signals for each journey and a RED baseline (rate, errors, duration)
   for the service level indicators. The person confirms the journeys and the
   targets.
2. **Code Generation** reads the contract and the observability design, adds
   a plan step **Instrument with OpenTelemetry**, and gives the developer the
   instrumentation rules:
   - only the OpenTelemetry API and SDK, no vendor SDK
   - OTLP to a collector, with the endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT`
   - Java: the OpenTelemetry Java agent for automatic spans and metrics,
     `@WithSpan` and a `Meter` for journey steps and business metrics,
     JSON logs with `trace_id` and `span_id`
   - one test for each journey that proves its entry span exists

Core AI-DLC does not do step 2 today: `code-generation` does not read
`observability-design`. This plugin adds that input.

The contract names no vendor and no backend. Where the telemetry goes is a
setting of the collector, not of the code.

## Layout

```text
.aidlc-plugin/plugin.json                        # manifest
contributions/construction/nfr-requirements.md   # Step 5b: write the contract
contributions/construction/code-generation.md    # Step 1b: read it; Step 4b: instrument
memory/templates/otel-observability-contract.md  # the contract's sections
```

## Build and test

You need [Bun](https://bun.sh) and a local build of AI-DLC
(`bun scripts/package.ts` in a clone of aidlc-workflows). Set `TOOLS` to its
tools directory, for example `../aidlc-workflows/dist/claude/.claude/tools`.

```bash
bun $TOOLS/aidlc-plugin-validate.ts .
bun $TOOLS/aidlc-plugin-build.ts . claude
bun $TOOLS/aidlc-plugin-test.ts . --install <project-with-aidlc> --harness claude
```

The test composes the plugin into a copy of the project. It does not change
the project.

## Not done yet

- A sensor that checks the generated code against the contract.
- Dashboards and alarms made from the contract at Observability Setup.
- A sandbox check that the running service emits the declared signals.
- Languages other than Java, tested.

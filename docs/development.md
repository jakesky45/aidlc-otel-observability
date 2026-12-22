# Develop the plugin

## Install from source

Build the plugin, then compose it into a project that has AI-DLC:

```bash
git clone https://github.com/jakesky45/aidlc-otel-observability otel-observability
cd otel-observability
bun <aidlc-tools>/aidlc-plugin-build.ts . claude
AIDLC_PLUGIN_ROOT=$PWD/dist/claude AIDLC_PROJECT_DIR=<your-project> AIDLC_HARNESS_DIR=.claude \
  bun dist/claude/hooks/compose.ts
```

`<aidlc-tools>` is the `.claude/tools` directory of an AI-DLC install. Clone
into a directory named `otel-observability`: the directory name must be the
plugin's name. Then run `/aidlc --doctor` in the project: the plugin's rows
must all pass.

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
docs/diagrams/plugin-flow.drawio                 # source of the README diagram (draw.io)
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

[readiness.md](readiness.md) lists what must be true before 1.0, and each real run.

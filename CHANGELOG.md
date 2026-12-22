# Changelog

Each release says what changed and why. Most changes came from a real
AI-DLC run that found a gap.

## 1.0.0 (22 Dec 2026)

The first release for general use. The plugin content is the same as
0.2.19, which had two clean runs on different scenarios: a new service
with the Java agent and Gradle, and an existing service with the starter,
a scheduled job and Amazon CloudWatch (see `docs/readiness.md`).

- Distribution: the catalogue `jakesky45-plugins` (`aidlc.marketplace` in
  the manifest). Install with `/plugin marketplace add
  jakesky45/aidlc-otel-observability` and `/plugin install
  otel-observability@jakesky45-plugins`. The `release` branch holds the
  built plugin, and each release is a tag on it.
- Verify tool: `--strict` exits 1 on FAIL, for CI. Without it the exit code
  stays 0 on PASS and on FAIL, as the stage needs. Why: a CI job that ran
  the tool passed on FAIL.
- Docs: a README in the order of AI-DLC's own plugin README, a diagram, and
  three guides: OpenTelemetry basics, what you get and how to run it, and
  existing services. The developer notes moved to `docs/development.md`.
- CI: the GitHub Actions are on their current releases (Node 20 warning).
- Checked against AI-DLC `main` of 22 Dec 2026: validate, build, the
  install test and every step anchor.

## 0.2.19 (20 Dec 2026)

Found by the third parking-permits run (plugin 0.2.18: no hand fix, no
plugin change). Not clean: Observability Verification gave FAIL because a
staff ID left the service in a metric exemplar, which the tool did not
catch, and Observability Setup gave no verdict to 2 of the 7 targets that
Build and Test handed it. Build and Test's one stop (two targets that only
a deployment can prove) was AI-DLC core's.

- Code Generation: when a value must not leave the service, keep it out of
  every signal, not only spans: turn exemplars off as the service's default
  in the agent extension or the starter (`otel.metrics.exemplar.filter` =
  `always_off`), or keep the value out before the instrumentation records
  it. Why: the service redacted `url.query` on the span, but the HTTP
  instrumentation records it on `http.server.request.duration` too, and
  the exemplar kept it. Setting it only in the deployed environment is not
  enough, because verify starts the jar without that environment.
- Verify tool: new plan field `forbidden_values` and check
  `export.no_forbidden_values`. It fails when a value that a journey sends
  appears anywhere in the export (a span, a metric attribute, an exemplar
  or a log record) and names each place. The plan is refused for a value
  shorter than 6 characters or one that no journey's request sends. Why: the leak was
  found only because the stage read `captured.jsonl` by hand.
- New tool `otel-observability-targets.ts`: it reads the Build and Test
  matrix and names each target that a stage owns but has no line, or no
  verdict, in its list. Observability Setup (Step 3c) and Observability
  Verification (Step 4) run it until it passes. Why: Setup left out two
  30-day targets whose SLO it had written, because another target's rule
  covered them. The doctor checks that the tool is installed (21 rows).
- Tests: the negative suite has two new cases. agent-query-leak: with the
  Java agent 2.34.0, a value in the query string reaches the span and an
  exemplar, and the new check names both. agent-query-redacted: the fixture
  extension does what Code Generation's rule asks (it redacts the span and
  turns exemplars off with `addPropertiesSupplier`), and the check passes.
- Review fixes before release: a 400 from a servlet filter or a controller
  is too late to keep a query string out (the instrumentation records it
  when the request starts); the starter sets the exemplar filter in
  `application.yaml`; a forbidden value must use only letters, digits, `.`,
  `_` and `-`, so encoding does not hide it; a line of the export that does
  not parse fails the check; the targets tool reads an owner written as a
  name, stops at the end of the matrix table, and fails when a target has
  two lines.

## 0.2.18 (19 Dec 2026)

Found by the second parking-permits run (plugin 0.2.17: no hand fix, no
plugin change; the tool passed 25 of 25 checks). The run was not fully
clean: Build and Test stopped on 9 operational targets, which the person
accepted, and Observability Verification gave PASS with 5 `Unverified`
targets, against its own rule.

- Build and Test: operational targets (SLI targets, targets measured over a
  window of real traffic such as a p95 over 1 hour, and the properties of
  alarm and SLO rules that read the contract's metrics) get Owning Stage
  `observability-setup` and Verdict `N/A`, when the plan runs Observability
  Setup and no Performance Validation owns them. Why: no build can measure a
  30-day SLO or an alarm that does not exist yet, so Build and Test failed
  by its own rule on 9 targets and stopped for the person; 5 latency
  targets went to Observability Verification, which can check only that
  the metric is exported.
- Observability Verification: the result line counts the `Not Met` and
  `Unverified` targets, and says again that any of them makes the result
  FAIL. Why: the run gave PASS with 5 `Unverified` latency targets.
- Known limit: when Observability Setup does not run its steps at all (the
  engine skips it), the targets that Build and Test gave it get no verdict.
  Build and Test's summary names them, so the approval gate shows them.
- Observability Setup, new Step 3c: it gives each target that Build and
  Test handed it a verdict (`Met`, `Unverified` or `Not Met`) with the rule
  that measures it, and names each target that is not `Met` in the
  completion summary. Why: without it, no stage would ever look at those
  targets again.
- Infrastructure Design: the Java agent is not a build output; the run
  configuration attaches it at a pinned version. Why: the run planned the
  agent jar into the Maven build, against Code Generation's rule.
- Infrastructure Design: it does not attach the agent or set the exporters
  for the Observability Verification run; it still describes the local run
  and its dependencies, such as the database. Why: the run wrote one with
  logs turned off, which would defeat the log checks.

## 0.2.17 (18 Dec 2026)

Found by a full review of the code, the stage texts and the outputs of the
parking-permits and stock-replenishment runs.

- Observability Verification, plan checks: the tool rejects a plan before it
  starts anything when the plan sets `OTEL_EXPORTER_OTLP_*` or an
  `*_EXPORTER` key in `start.env`, has no journeys or a duplicate id, has a
  journey without a request method or path, has an unknown `expect` key, a
  log check without `span_name`, an `expect` that checks nothing, or a bad
  `series` entry. Why: such a plan passed or failed for the wrong reason.
- Observability Verification, journeys: the tool sends a W3C `traceparent`
  header with each journey and reads only that journey's trace. Why: spans
  were matched by name, so a span of another request could pass a journey.
- Observability Verification, `no_span`: it also reads `http.target`, and it
  fails when no SERVER span arrived at all. Why: with no spans, the absence
  of a health span proved nothing.
- Observability Verification, new `start.artifact` and the check
  `artifact.no_sdk`: the application jar must not hold an
  `opentelemetry-sdk` jar or an extension's services file. Why: the
  parking-permits jar held the extension classes, and no build check found
  it.
- Observability Verification, runs: the tool deletes old evidence first and
  writes evidence with a `run.error` check when it stops on an error; it
  strips `OTEL_*` from its own environment, does not follow redirects, uses
  timeouts on each request, stops the whole process group of the service,
  and stops the service and the collector on SIGINT and SIGTERM. Plans and
  evidence can be named per service; the sensor reads every evidence file.
- Code Generation: the rules now go into the delegation prompt of step 4
  (before step 4, not after it); a new step after step 5 writes a Telemetry
  section in the code summary (journeys, spans, metrics, log fields, run
  settings, a local start command and the jar path). New rule: no raw
  request values in telemetry. Why: in the runs, the rules came after the
  code was written, and verification took the start command from the
  Dockerfile.
- NFR Requirements, Infrastructure Design and the contract template: one
  meaning of an alerting counter (a business counter that an alarm or an
  SLO reads, never an instrumentation metric); availability as non-5xx
  over all answered requests; latency targets on histogram bucket
  boundaries; a new Log fields line; a target from an earlier stage is
  confirmed with its source, a new one is proposed. Why: the runs defined
  alerting in three ways and wrote availability as 1 minus 5xx over all.
- New Observability Setup contribution: names match the contract,
  availability and latency as above, the meaning of missing data, no
  collector configuration in the service repository.
- README: requirements, install, and build and test sections.

## 0.2.16 (18 Dec 2026)

Found by the parking-permits run (mvp, new service, Java agent).

- Observability Verification, `series`: the tool now reads the telemetry
  exported after the service is ready and before the first journey, and
  requires each value at 0 there. Why: the refusal journeys ran before the
  first export, so the series showed 1, and the 0.2.15 check passed without
  proving the add(0) at startup.
- Observability Verification, new `log_attributes` for a journey: the log
  fields that the contract names. The check `<journey>.log_attributes`
  needs one log record of that journey that carries every key. Why: the
  exported log records had a trace id but no fields, because the run
  configuration misspelt the agent's setting; the tool did not see it.
- Code Generation: write named log fields as key-value pairs and set
  `OTEL_INSTRUMENTATION_LOGBACK_APPENDER_EXPERIMENTAL_CAPTURE_KEY_VALUE_PAIR_ATTRIBUTES`.
- Code Generation: compile an agent extension against the SDK version that
  the pinned agent ships. Why: the extension took 1.49.0 from the Spring
  Boot parent while agent 2.34.0 ships 1.68.0.
- Domain Design (new contribution, after step 4): no component for request
  counts, errors, durations or health; a business count belongs to the
  component that decides. Why: Domain Design proposed a Service Health
  component with a hand-written request-error count.

## 0.2.15 (18 Dec 2026)

- Observability Verification, new `series` in the verify plan: for an
  alerting metric, the attribute values the contract names. The check
  `metric.<name>.series` passes only when the first export has a series for
  each value, which proves the add(0) at startup. Why: the room-booking run
  could prove the zero series per reason only by reading the captured file
  by hand; the metric check proved only that the name was exported.
- Infrastructure Design: prove that an agent extension loaded by what it
  does, not by a log line. Why: the agent writes no log line when it loads
  an extension, so the room-booking run's post-deploy check could not be
  seen.
- NFR Requirements, Step 5: SLIs from the service's own metric count only
  the requests it answered. The contract says so and names the check that
  covers an outage.

## 0.2.14 (18 Dec 2026)

- Code Generation, agent extension in a Spring Boot build: exclude the
  extension's SDK artifacts from `spring-boot-maven-plugin` (or build the
  extension in its own module), and check that no `opentelemetry-sdk` jar
  is in the application jar. Why: Spring Boot's repackage includes
  `provided` dependencies, so a `provided` SDK SPI pulled the whole SDK
  into `BOOT-INF/lib` (checked with Spring Boot 3.5.16). Found by the
  room-booking run at the Code Generation plan.

## 0.2.13 (17 Dec 2026)

Found by the room-booking run (brownfield, feature scope) at NFR
Requirements:

- For a service that already exists, `service.name` is its current name
  (for example `spring.application.name`), not the unit name. Why: the unit
  name (`u1-booking-cancellation`) would break the telemetry history of the
  existing `room-booking` service.
- A path that the requirements keep out of traces (a health probe) is a
  journey of its own, marked **not traced**, with a Traced column in the
  contract template. Why: Code Generation and Observability Verification
  act on such a journey, but Step 5b did not say to list it.
- Step 5b gives the path of the contract template. Why: the run looked for
  it under `.claude/` first.

## 0.2.12 (17 Dec 2026)

- The verify plan has `start.java_agent` for the Java agent path: the agent
  version that the run configuration pins, and the agent extension jars
  the build makes. The tool gets that agent version from Maven Central,
  checks its SHA-256, caches it and attaches it with `JAVA_TOOL_OPTIONS`.
  Why: a service that gets the agent only inside its image (an `ADD` line
  in the Dockerfile) has no agent jar for a local verification run.
- New check `identity.instrumentation` on the agent path: all telemetry
  must come from the agent (`telemetry.distro.name`) at the pinned version.
  It fails when the agent did not attach, or when the Spring Boot starter
  sends as well. New negative case: agent-and-starter.
- Code Generation: build the agent extension jar in the project's own
  build, with its SDK dependencies compile-only, and give the agent
  version and the extension path in the Telemetry section.

## 0.2.11 (17 Dec 2026)

- Step 5b of NFR Requirements and the README give the AWS Well-Architected
  best practices that each contract section follows. Why: a reviewer can
  check the contract against a public standard. The IDs are from the
  current Framework; OPS04 is now safe deployment, so the telemetry
  practices are OPS01, OPS02, OPS06, REL06, REL11, PERF01 and FND03.

## 0.2.10 (17 Dec 2026)

- The contract says for each journey whether it writes a log line on its
  normal path ("none per call" for a read or a probe), and the verify plan
  checks log correlation only where it does. Why: in the stock-api run, the
  plan required a correlated log line on the stock read, which correctly
  logs nothing, so verification failed on a correct service.

## 0.2.9 (17 Dec 2026)

- The manifest requires AI-DLC 2.12.0 or later (`core@>=2.12.0`). Why:
  AI-DLC 2.11.5 ignores `memory/templates/`, so the contract and
  verification templates do not arm the required-sections sensor there.

## 0.2.8 (17 Dec 2026)

- The verify tool starts the service in a process group of its own and
  stops the whole group. Why: on Linux, `sh` (dash) stays as the parent of
  the service, so signalling `sh` left the service running; the next
  verification then talked to the old service. Found by the first CI run.
- The verify tool stops with a clear error when something already answers
  at the service's address.
- CI: `.github/workflows/ci.yml` (AI-DLC 2.12.0 and 2.11.5, the negative
  test on Linux).

## 0.2.7 (17 Dec 2026)

- NFR Design and Code Generation: the build's tests do not build an OTLP
  receiver or a stand-in collector. Observability Verification owns each
  criterion that needs real OTLP export. The build tests collector failure
  with a test exporter that fails and then recovers. Why: in the stock-api
  run, NFR Design proposed a stand-in receiver in the test suite, which
  repeats the verify stage with a weaker stand-in.
- The doctor check and the placement test cover NFR Design.
- LICENSE (MIT No Attribution, as AI-DLC) and this changelog.

## 0.2.6 (17 Dec 2026)

- Code Generation: a journey that the contract marks not traced is left out
  of traces with one sampler class, installed with `addSamplerCustomizer`: a
  bean with the Spring Boot starter, an agent extension with the Java agent.
  Why: the Java agent has no setting that excludes a URL path, and the rule
  was missing.
- Negative test: three Java agent cases. Placement test: each plugin step
  lands before its stage's Completion Handoff. Doctor check: 14 rows in
  `/aidlc --doctor`. Version matrix runner.

## 0.2.5 (17 Dec 2026)

- Negative end-to-end test: a fixture app with five faults; each fault must
  fail its own checks. Why: to prove that the checks catch faults.
- The verify tool stops at once when the service exits before it is ready.
  Why: the first negative run waited for the full timeout.
- `docs/readiness.md`.

## 0.2.4 (17 Dec 2026)

- Build and Test records OTLP-export targets as owned by Observability
  Verification (verdict N/A) while that stage is ahead; the verify report
  closes them in a Targets section. Why: in the orders-api run, Build and
  Test marked them Unverified.

## 0.2.3 (17 Dec 2026)

- Infrastructure Design marks the metrics that alarms and SLOs use as
  alerting in the contract. Why: NFR Requirements writes the contract before
  the alarms exist.

## 0.2.2 (17 Dec 2026)

- A counter that the contract marks alerting is recorded at 0 at startup and
  always verified. Why: a counter on an untaken error path was never
  exported, so its alarm had no data.

## 0.2.1 (17 Dec 2026)

- Verify plan: per-journey log correlation, journey chaining (a value from
  one response in a later request) and optional metrics. Why: lessons from
  the first real verify run.

## 0.2.0 (17 Dec 2026)

- The Observability Verification stage: runs the built service against a
  pinned fixture collector (core `otelcol`, SHA-256 checked) and checks the
  contract. An advisory sensor reads its evidence.

## 0.1.3 (16 Dec 2026)

- With the Spring Boot starter, an integration test per journey proves the
  entry span.

## 0.1.2 (16 Dec 2026)

- Java instrumentation follows the design's choice: the Java agent by
  default, the Spring Boot starter for a named reason.

## 0.1.1 (16 Dec 2026)

- The contract describes a Telemetry Interface, not a collector. RED metrics
  come from `http.server.request.duration`. Manual instrumentation is
  testable with an injected `OpenTelemetry`.

## 0.1 (16 Dec 2026)

- NFR Requirements writes an observability contract for each service unit.
  Code Generation instruments the code to it. Java first.

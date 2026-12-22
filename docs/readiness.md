# Readiness for 1.0

This list says what must be true before the plugin is published as 1.0.
Each step needs evidence: a test result, a run record or a link. Tick a step
only when its evidence is in this file.

The plugin stays a separate plugin in its own repository. It does not ask to
be merged into AI-DLC core.

## 1. The checks catch faults

The verify tool must fail on a service that breaks its contract, not only
pass on a good one.

- Fixture: `tests/fixtures/java-app`, a small Spring Boot service. The
  default build uses the OpenTelemetry Spring Boot starter; the `agent`
  profile builds it for the OpenTelemetry Java agent. One sampler class in
  `tests/fixtures/health-sampler` leaves health probes untraced: a bean with
  the starter, an agent extension with the agent. The app meets its
  contract, and `FIXTURE_FAULT` or the run configuration switches on one
  fault at a time.
- Test: `tests/e2e/negative.ts`. The good case must PASS. Each fault case
  must FAIL on exactly its named checks, and on no other check.

| Case | Fault | Must fail |
|---|---|---|
| good | none | nothing |
| wrong-service-name | the run configuration gives another `service.name` | `identity.service.name` |
| no-entry-span | the Spring MVC instrumentation is off | `J1.span`, `J1.log_correlated`, `J1.log_attributes`, `J2.span`, `J3.no_span` (no SERVER span arrived, so the absence proves nothing), `metric.http.server.request.duration`, `logs.trace_id` |
| uncorrelated-logs | J1 logs outside the request's trace | `J1.log_correlated`, `J1.log_attributes`, `logs.trace_id` |
| no-log-fields | the run configuration turns off the capture of log key-value pairs | `J1.log_attributes` |
| wrong-namespace | the run configuration gives another `service.namespace` | `identity.service.namespace` |
| traced-health | health probes are traced | `J3.no_span` |
| no-zero-init | the alerting counter is not recorded at startup | `metric.fixture.items.rejected`, `metric.fixture.items.rejected.series` |
| nonzero-at-start | the alerting counter is 1 before the first journey | `metric.fixture.items.rejected.series` |
| agent-good | none, with the Java agent and the sampler extension | nothing |
| agent-no-extension | the Java agent runs without the sampler extension | `J3.no_span` |
| agent-no-zero-init | with the Java agent, the alerting counter is not recorded at startup | `metric.fixture.items.rejected`, `metric.fixture.items.rejected.series` |
| agent-and-starter | the plan says the Java agent, but the build also has the Spring Boot starter | `identity.instrumentation`, `artifact.no_sdk` |

Not a runtime check: hand-written RED counters (for example an
`http_requests_total` counter next to `http.server.request.duration`). A
running service cannot show that a metric is redundant. Code Generation's
rules forbid it, and review must find it.

Weak check: `logs.trace_id` passes when one log record has a trace id (the
good run had 1 of 15, because startup logs have none). The per-journey
`log_correlated` check is the strong one; keep it on every traced journey.

Reliability and versions: `tests/e2e/matrix.ts` runs the cases for many
rounds across collector versions (default 0.167.0 and 0.166.0) and
instrumentation versions (default 2.34.0 and 2.33.1), and logs each result.
`--summary` marks each combination OK, FLAKY or WRONG.

Matrix evidence: 17 Dec 2026, macOS arm64, plugin 0.2.6 tool: 1,388 runs in
39 rounds (stopped early, enough evidence), 0 wrong, 0 flaky: all 36
combinations OK (collector 0.167.0 and 0.166.0, instrumentation 2.34.0 with
SDK 1.68.0 and 2.33.1 with SDK 1.67.0, nine cases each). Part of it ran
while an AI-DLC session used the same machine. Run the matrix again before
the collector pin moves or for a new instrumentation release.

Evidence: 17 Dec 2026, plugin 0.2.5, otelcol 0.167.0, Spring Boot 4.1.3 with
starter 2.34.0, macOS arm64: 6 of 6 cases behaved as expected. The first
run also found a tool fault: when the service exited at startup, the tool
waited for the full timeout. Fixed in 0.2.5. Second run, 17 Dec 2026, plugin 0.2.6, with the agent cases and the rule
that a case fails on exactly its named checks: 9 of 9 cases behaved as
expected, with the starter and with the Java agent 2.34.0. Third run,
17 Dec 2026, plugin 0.2.12: the agent cases now attach the agent through
`start.java_agent` (the tool gets it from Maven Central and checks its
SHA-256); 10 of 10 cases behaved as expected, with the new
agent-and-starter case. Fourth run, 18 Dec 2026, plugin 0.2.17: 13 of
13 cases behaved as expected, with the new no-log-fields, wrong-namespace
and nonzero-at-start cases, the series checks and `artifact.no_sdk`. Fifth
run, 20 Dec 2026, plugin 0.2.19: 15 of 15 cases behaved as expected, with
the new agent-query-leak and agent-query-redacted cases. With agent
2.34.0, the value in the query string reached the span and an exemplar of
`http.server.request.duration`, and `export.no_forbidden_values` named
both places. With Code Generation's fix (the span redacted, and
`otel.metrics.exemplar.filter` = `always_off` from the extension's
`addPropertiesSupplier`), the check passed.

- [x] Step 1 done.

## 2. Both instrumentation paths work

The orders-api and stock-api runs chose the Spring Boot starter. The
room-booking run chose the Java agent.

- The agent cases of step 1 run the same app and contract with the
  OpenTelemetry Java agent 2.34.0 and the sampler extension.
- The agent has no setting that excludes a URL path from traces (checked in
  the agent configuration documentation, December 2026). Code Generation's
  rule since 0.2.6: one sampler class, installed with
  `addSamplerCustomizer`, as a bean with the starter and as an agent
  extension with the agent. The agent's declarative configuration has a
  rule-based sampler, but the agent's support for it is experimental.
- Since 0.2.12, the verify plan names the agent version that the run
  configuration pins, and the tool attaches that agent itself. The check
  `identity.instrumentation` proves that all telemetry came from the agent
  at that version. Found before the room-booking run reached Code
  Generation: that service gets the agent only inside its image, so a
  local run had no agent jar.
- Done: the room-booking run (18 Dec 2026, plugin 0.2.14 at verify) chose
  the agent that its `Dockerfile` already attaches. Verify PASS, 19 of 19
  checks, with `identity.instrumentation` at
  `opentelemetry-java-instrumentation` 2.34.0 and `J5.no_span` from the
  sampler extension.

Evidence: 17 Dec 2026, plugin 0.2.6: agent-good PASS; agent-no-extension
fails only `J3.no_span`; agent-no-zero-init fails only the alerting metric.
The agent and the starter give the same span and metric names.

- [x] Step 2 done.

## 3. Clean runs on varied intents

Three or four AI-DLC runs with no hand fixes. Vary the service, the scope
(`mvp` and `feature` at least) and include one brownfield run. Record each
run below: the plugin version, the result and the gaps it found.

Each run below is a local run in a scratch project; its project files are
not published.

A run is **clean** when all of these are true:

- no person fixed a file by hand;
- the plugin did not change during the run;
- no stage stopped for the person because of something the plugin adds:
  the observability contract, its SLIs and alarms, the telemetry rules, or
  Observability Verification.

The test for a stop: without the plugin, would the run still have stopped
there? If yes, the stop is AI-DLC core's (for example a Build and Test
target that a deployment must prove), and it does not count against the
plugin. Each row names every stop, its target IDs and its cause, so a
reader can judge it.

Stage evals: `tests/evals/` checks one stage at a time on the files of a
finished run, with no person (`setup-stage-eval.sh`, then the stage with
`--single`, then the grader). Evidence, 19 Dec 2026, plugin 0.2.18, Build
and Test on the second parking-permits run, three tries: each time, every
SLI, alarm and 1-hour latency target went to `observability-setup` with
`N/A`. No try passed the stage as a whole: in two, the eval harness blocked
commands; in the third, two targets without a plugin part (NFR6.2, a
gateway precondition, and NFR8.3, a start-up exit with no test) stayed
`Unverified`. The same NFR8.3 was `Met` in the full run, so the model does
not judge it the same each time.

| Run | Plugin | Scope | Result | Gaps found |
|---|---|---|---|---|
| orders-api | 0.1.1 to 0.2.2 | mvp | PASS after hand fixes | contract written before alarms (0.2.3); OTLP targets unowned in Build and Test (0.2.4) |
| stock-api | 0.2.4 to 0.2.9 | mvp | PASS on the second verify run; two hand fixes | NFR Design proposed a stand-in OTLP receiver in the tests (0.2.7); verify required a log line on a read that correctly logs nothing (0.2.10). Right first time: the contract (alerting counter marked, SLIs with sources), the starter chosen for a named reason (Jib, no `-javaagent`), the untraced-health sampler (0.2.6), add(0), Build and Test handing OBS-EXPORT to verification (0.2.4). Infrastructure Design was skipped, so 0.2.3 is still untested. |
| room-booking | 0.2.11 to 0.2.14 | feature, brownfield | PASS on the first verify run, 19 of 19 checks; no hand fix by a person. Not clean: the plugin changed during the run | The verify tool did not attach the agent that the image pins (0.2.12); service.name taken from the unit, not the existing service, and the health probe not listed as a journey (0.2.13); Spring Boot repackage put the `provided` SDK jars into the service jar, found and fixed by the developer agent in Code Generation (0.2.14). Open: the metric check proves only that a name is exported, so the zero series per reason were read by hand from `captured.jsonl`; the agent logs no line when it loads an extension. Right first time: the agent path chosen from the existing `Dockerfile`, the alerting counter with add(0) per reason, the alarm and SLIs carried into Infrastructure Design and Observability Setup, the extension jar with no SDK classes. |
| stock-replenishment | 0.2.15 | feature, brownfield | **Clean.** PASS on the first verify run, 20 of 20 checks; no hand fix, no plugin change during the run | None. Right first time: Reverse Engineering found the starter and the existing alerting counter; the contract kept the existing service name and journeys, and added the new journey and a separate alerting counter; `series` proved both counters at 0 in the first export (0.2.15); the SLIs say they count only answered requests (0.2.15); the starter path was kept. The plugin's own stage cost USD 1.32 in the audit log. |
| parking-permits | 0.2.15 | mvp, new service, 4 units, Java agent | PASS after one in-run fix: no fix by a person and no plugin change, but the stage found by reading `captured.jsonl` a gap the tool passed (log records without their fields: a misspelt agent setting), and the run fixed it through Request Changes | The series check passed on values of 1, because the refusal journeys ran before the first export (0.2.16: read before the first journey, require 0); the tool did not check log fields (0.2.16: `log_attributes`); the extension compiled against SDK 1.49.0 from the Spring Boot parent while agent 2.34.0 ships 1.68.0 (0.2.16); Domain Design proposed a health component with a hand-written error count (0.2.16: Domain Design contribution). Right first time: the agent path, the SDK excludes in the plan from the start (0.2.14), alerting counters `none in U1 to U3` with the refusal counter in U4, three refusal reasons at 0, the SLI outage line (0.2.15). The 0.2.16 tool, run on this build: PASS, with the three reasons at 0 before the first journey; without the log setting, `J1.log_attributes` fails. |
| parking-permits (again) | 0.2.17 | mvp, new service, 4 units, Java agent, PostgreSQL | Tool PASS on the first verify run, 25 of 25 checks; no hand fix, no plugin change, no Request Changes. Not clean: the person accepted Build and Test's failure on 9 operational targets, and the verify report gave PASS with 5 `Unverified` latency targets, against its own rule (0.2.18) | Build and Test failed by its own rule on 9 operational targets (the contract's 30-day SLOs and the alarm-rule properties), accepted by the person at the stage's failure question (0.2.18: Owning Stage `observability-setup`); Infrastructure Design put the agent in the Maven build and wrote its own verification run with logs off, both overruled by later stages (0.2.18). Right first time: the contract's Log fields line, availability as non-5xx over all, latency on a bucket boundary, confirmed and proposed targets (0.2.17); the step 4 rules and the code-summary Telemetry section (0.2.17); `artifact.no_sdk`, `log_attributes` on three journeys, both refusal reasons at 0 before the first journey, each journey matched by its own trace; the embedded database started before the service. |
| parking-permits (third) | 0.2.18 | mvp, new service, 2 units, Java agent, PostgreSQL | Not clean: two stops and one gap. (1) Build and Test: NFR3.3-PROBE (a request that skips the sign-in proxy) and NFR5.3-RTO (a 1-hour restore) need a deployed environment, which the plan skips; the person accepted them. AI-DLC core's: the run would have stopped without the plugin. (2) Observability Verification gave FAIL: the tool passed 22 of 22 checks, then the stage found by reading `captured.jsonl` a staff ID in a metric exemplar (U2-NFR3.13-SIGNAL `Not Met`); the person approved the stage with the gap recorded. The plugin's: its rules did not prevent it and its tool did not catch it (0.2.19). (3) Observability Setup left 2 of the 7 targets that Build and Test gave it with no verdict (U1-NFR1.1-VALUE, U1-NFR2.1); it did not stop the run. The plugin's (0.2.19). No hand fix to the run's output, no plugin change. While verify ran, Docker Compose was installed on the machine, outside the run; the stage started its database with `docker run` and did not use it. USD 64.95 for the whole run, verify USD 1.82, Setup USD 1.64 | The service's span processor redacted `url.query` on the span only, and the HTTP instrumentation records the same attribute on `http.server.request.duration`, where an exemplar keeps it (0.2.19: the redaction rule covers every signal; the tool check `export.no_forbidden_values`); Setup's list missed two targets that another target's rule also covered (0.2.19: `otel-observability-targets.ts`, which Setup and verify run). Right first time (0.2.18): the agent kept out of Maven, the verify run left to its stage with the database; every SLI, alarm and 30-day target sent to `observability-setup` with `N/A`, and a requirement with a local and a 30-day part split into two rows; verify gave FAIL on a `Not Met` target; Setup gave 30-day targets `Unverified`, not `Met`. Core: Infrastructure Design designed ECS, RDS, staging, production and a CI pipeline for a version one that the team said runs locally with no CI. |
| parking-permits (fourth) | 0.2.19 | mvp, new service, 4 units, Java agent, PostgreSQL, Gradle | Clean: no hand fix, no plugin change, no stop. Build and Test gave every target it owns `Met`, with no failure to accept, and handed 8 targets to verify and 6 to Setup. Observability Verification gave PASS on its first run, 22 of 22 checks: the stage put 2 values in `forbidden_values` by itself (a refused applicant's staff ID and a rejected 74-character header), and `export.no_forbidden_values` passed. `otel-observability-targets.ts` passed for verify (8 of 8) and for Setup (6 of 6: 2 `Met`, 4 `Unverified`). The audit has 11 errors and sensor failures, all from AI-DLC core (message IDs, review table format, sensor re-runs on core stages); each was corrected in the run and none stopped it. USD 87.04 for the whole run, Setup USD 6.23; 21 hours 13 minutes of clock time | Right first time (0.2.19): Code Generation left exemplars at the agent default and said why (the staff ID travels only in a header, header capture is off and there is no query string, so no attribute carries it), and the forbidden-values check proved it; Setup listed every handed target, including the ones another target's rule also covers. Not checked by this run: the exemplar setting itself, because no value reached an attribute. The container image was not built, because Docker on this machine has no BuildKit; verify ran the jar. |
| stock-api nightly reorder job | 0.2.19 | feature, existing service, 4 units, Spring Boot starter, scheduled job, CloudWatch | Clean: no hand fix, no plugin change, no stop. Reverse Engineering found the starter and the existing alerting counter; the contract kept the service name and the existing journeys and added the job (J5, one INTERNAL span per run) and the read and close routes. Code Generation kept the starter. Build and Test gave no failure to accept: the job's span, counter and log lines are `Met` on in-memory exporters, and the two job alarms went to Setup. Observability Verification gave PASS on its first run, 22 of 22 checks; J5 is under `## Gaps` with where each signal is proved, as the stage says. `otel-observability-targets.ts` passed for verify (2 of 2) and for Setup (7 of 7: 3 `Met`, 4 `Unverified`). Setup, on Amazon CloudWatch, wrote the no-run alarm so that missing data breaches (`absent_over_time` in the PromQL alarm, and a classic-alarm fallback with `TreatMissingData=breaching`). The audit's 5 errors and sensor failures are AI-DLC core's (message IDs, traceability sensor re-runs). USD 101.07 for the whole run; 27 hours 5 minutes of clock time | Right first time (0.2.19): the first scheduled-job journey; one alerting counter with an `outcome` attribute serves both the failure alarm and the 26-hour no-run alarm; the no-run alarm is created disabled until the first run is counted. Setup lists checks for the platform where AWS documentation does not confirm a limit (the 26-hour PromQL range, the exported metric name). |

## 4. CI on this repository

A GitHub Actions workflow runs the unit tests, `aidlc-plugin-validate`,
`aidlc-plugin-build`, `aidlc-plugin-test` and step 1's negative test on
Linux.

Workflow: `.github/workflows/ci.yml`. Job `plugin` installs AI-DLC 2.12.0
(signed release, attestation checked), makes a scratch project
with `aidlc config`, runs `aidlc plugin validate`, `test` and `build` as the
authoring guide says, then `bun test tests/` on that install. Job `negative`
runs the negative cases on Linux. It also runs nightly.

Evidence: run 50140521937, 17 Dec 2026, plugin 0.2.8: green on AI-DLC 2.12.0
and 2.11.5 (validate VALID, plugin test 0 drops, 27 of 27 tests on each
install) and on Linux (9 of 9 negative cases). The first run (50139773629)
found two faults: the checkout folder must have the plugin's name, and on
Linux the verify tool left the service running (fixed in 0.2.8).

AI-DLC 2.11.5 composes the plugin but ignores `memory/templates/`, so the
contract and verification templates do not arm the required-sections
sensor there. The plugin works fully from 2.12.0.

Since 0.2.9 the manifest has the floor `core@>=2.12.0`. CI run 50148108261:
AI-DLC 2.11.5 still composed the plugin, so 2.11.5 does not apply the floor
(it predates the range check, or `plugin test` does not apply ranges). CI
now tests supported releases only: 2.12.0 until the next stable release,
then the latest and the one before it.

- [x] Step 4 done.

## 5. Compatibility with AI-DLC and the collector

The plugin adds fragments at numbered steps of seven core stages: Domain
Design, NFR Requirements, NFR Design, Infrastructure Design, Code Generation
(after step 1, before step 4 and after step 5), Build and Test and
Observability Setup.
`/aidlc --doctor` and `tests/composed.test.ts` list each place. If core
renumbers a step, a fragment can land in the wrong place.

- CI composes the plugin against the latest AI-DLC release and the one
  before it.
- CI runs step 1 against the pinned collector and the next release before
  the pin moves.
- The README says which AI-DLC versions each plugin release supports.

Done in 0.2.6:
- `tests/composed.test.ts` composes the plugin into a copy of AI-DLC and
  fails when a plugin step lands after its stage's Completion Handoff, the
  same check as AI-DLC's reference plugin `test-pro`. It runs with
  `bun test tests/`.
- `tools/otel-observability-doctor.ts` adds rows to `/aidlc --doctor`
  (21 rows in 0.2.19):
  the installed stage, sensor and tools, each plugin step and its place, and
  Java and `tar` (advisory).

Evidence: 17 Dec 2026, AI-DLC 2.12.1 preview (90597cb): 25 tests pass; the
doctor shows 14 `ok` rows; the placement check reports a step put after
Completion Handoff. CI tests AI-DLC 2.12.0, the only supported release
today; when the next stable release comes, CI tests it and the one before
it.

## 6. Cost

Measure the tokens and the stage time that the plugin adds to a run, with
`/aidlc-session-cost`.

Evidence: parking-permits run, 19 Dec 2026, plugin 0.2.17, from the audit
log's per-stage cost: the whole run cost USD 101.36; Observability
Verification cost USD 2.13, about 2 %. Code Generation, which follows the
plugin's rules, cost USD 45.47 of the total.

Earlier evidence: stock-api run, 17 Dec 2026, from the audit log's per-stage cost:
the whole run cost USD 42.48; the plugin's own stage (Observability
Verification) cost USD 1.53, about 4 %. The plugin's steps inside NFR
Requirements and Code Generation are not split out in the log; an estimate
for the plugin's whole share is 5 to 8 %. Still to do: a run with and
without the plugin for a measured figure.

## 7. Publication

- Done in 0.2.7: a LICENSE file (MIT No Attribution, as AI-DLC) and a
  CHANGELOG.
- Done in 0.2.11: Well-Architected references for the contract sections
  (Step 5b and the README), checked against the current Framework pages.
- A last scan for names, accounts and internal URLs from other work
  before the repository is made public.

## 8. Maintainer fit

A short summary with the evidence from this file on RFC #3343. Ask for
stable anchors (or named anchors) for the fragments, and where third-party
plugins are listed.

## After 1.0: candidates

- Publish the health sampler as a versioned artefact (an agent extension
  that is also a starter bean). Code Generation then adds it instead of
  writing the same class in each service.
- Dashboards and alarms as one reusable module, built on the
  semantic-convention names (`http.server.request.duration`) and the
  contract's alerting metrics. CloudWatch first.
- A verify journey that drives each alerting counter (for example a
  reservation beyond the stock, answered 409), and a check that the counter
  is at least 1 after it. Today the `series` check proves each value at 0
  before the first journey, but not the increase, which only the unit tests
  prove.
- At NFR Requirements, ask which business volumes matter (demand counters,
  an early-warning stock gauge), with the cardinality caution.
- Not a candidate: a wrapper library around the OpenTelemetry API. Code
  depends on the API; standardise in configuration, conventions and
  extensions.

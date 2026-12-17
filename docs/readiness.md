# Readiness for 1.0

This list says what must be true before the plugin is published as 1.0.
Each step needs evidence: a test result, a run record or a link. Tick a step
only when its evidence is in this file.

The plugin stays a separate plugin in its own repository. It does not ask to
be merged into AI-DLC core.

## 1. The checks catch faults

The verify tool must fail on a service that breaks its contract, not only
pass on a good one.

- Fixture: `tests/fixtures/java-app`, a small Spring Boot service with the
  OpenTelemetry Spring Boot starter. It meets its contract, and
  `FIXTURE_FAULT` or the run configuration switches on one fault at a time.
- Test: `tests/e2e/negative.ts`. The good case must PASS. Each fault case
  must FAIL on exactly its named checks, and on no other check.

| Case | Fault | Must fail |
|---|---|---|
| good | none | nothing |
| wrong-service-name | the run configuration gives another `service.name` | `identity.service.name` |
| no-entry-span | the Spring MVC instrumentation is off | `J1.span`, `J1.log_correlated`, `J2.span`, `metric.http.server.request.duration`, `logs.trace_id` |
| uncorrelated-logs | J1 logs outside the request's trace | `J1.log_correlated`, `logs.trace_id` |
| traced-health | health probes are traced | `J3.no_span` |
| no-zero-init | the alerting counter is not recorded at startup | `metric.fixture.items.rejected` |

Not a runtime check: hand-written RED counters (for example an
`http_requests_total` counter next to `http.server.request.duration`). A
running service cannot show that a metric is redundant. Code Generation's
rules forbid it, and review must find it.

Weak check: `logs.trace_id` passes when one log record has a trace id (the
good run had 1 of 15, because startup logs have none). The per-journey
`log_correlated` check is the strong one; keep it on every traced journey.

Evidence: 17 Dec 2026, plugin 0.2.5, otelcol 0.167.0, Spring Boot 4.1.3 with
starter 2.34.0, macOS arm64: 6 of 6 cases behaved as expected. The first
run also found a tool fault: when the service exited at startup, the tool
waited for the full timeout. Fixed in 0.2.5. The rule that a case fails on
exactly its named checks was added after this run, from its output; the
next run confirms it.

- [x] Step 1 done.

## 2. Both instrumentation paths work

Both runs so far chose the Spring Boot starter. Run one intent where the
design chooses the OpenTelemetry Java agent, the default.

Evidence: (not yet run)

## 3. Clean runs on varied intents

Three or four AI-DLC runs with no hand fixes. Vary the service, the scope
(`mvp` and `feature` at least) and include one brownfield run. Record each
run below: the plugin version, the result and the gaps it found.

| Run | Plugin | Scope | Result | Gaps found |
|---|---|---|---|---|
| orders-api | 0.1.1 to 0.2.2 | mvp | PASS after hand fixes | contract written before alarms (0.2.3); OTLP targets unowned in Build and Test (0.2.4) |
| stock-api | 0.2.4 | mvp | (running) | |

## 4. CI on this repository

A GitHub Actions workflow runs the unit tests, `aidlc-plugin-validate`,
`aidlc-plugin-build`, `aidlc-plugin-test` and step 1's negative test on
Linux.

Evidence: (no workflow yet)

## 5. Compatibility with AI-DLC and the collector

The plugin adds fragments at numbered steps of core stages
(`nfr-requirements` after step 5, `infrastructure-design` after step 5,
`code-generation` after steps 1 and 4, `build-and-test` after step 1). If
core renumbers a step, a fragment can land in the wrong place.

- CI composes the plugin against the latest AI-DLC release and the one
  before it.
- CI runs step 1 against the pinned collector and the next release before
  the pin moves.
- The README says which AI-DLC versions each plugin release supports.

Evidence: (not yet)

## 6. Cost

Measure the tokens and the stage time that the plugin adds to a run, with
`/aidlc-session-cost`.

Evidence: (not yet)

## 7. Publication

- A LICENSE file (Apache-2.0, as upstream) and a CHANGELOG.
- Well-Architected references in the contract sections, checked against
  the AWS documentation.
- A last check for employer content.
- The employer's open-source policy is checked before the repository is
  made public.

## 8. Maintainer fit

A short summary with the evidence from this file on RFC #3343. Ask for
stable anchors (or named anchors) for the fragments, and where third-party
plugins are listed. This is a public post: it waits for the owner's
approval.

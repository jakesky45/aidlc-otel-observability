---
target: nfr-requirements
plugin: otel-observability
adds:
  produces:
    - otel-observability-contract
  required_sections:
    - "Service Identity"
    - "Telemetry Interface"
    - "Journeys"
    - "Signals"
    - "Service Level Indicators"
fragments:
  - anchor: after-step:5
    order: 100
---

## fragment: after-step:5

### Step 5b (otel-observability): Write the observability contract

Do this step for each unit of work of kind `service`. Skip it for other kinds.

Write `otel-observability-contract.md` to the same per-unit record dir as
`observability-requirements.md`. Use the `otel-observability-contract`
template, at `aidlc/spaces/<active-space>/memory/templates/otel-observability-contract.md`. The contract is the single source for the telemetry of this
service: Code Generation instruments the code from it.

1. **Service Identity.** Give the OpenTelemetry resource attributes:
   `service.name` (for a service that already exists, its current name, for
   example from `spring.application.name`, the image name or the run
   configuration, so that its telemetry history continues; for a new
   service, lowercase and hyphenated, from the unit name),
   `service.namespace` (the system or product name) and
   `deployment.environment.name` (supplied at run time, not in code).
   Well-Architected: FND03-BP01.
2. **Telemetry Interface.** State how the service gives its telemetry to
   the platform. This is an interface, not a collector configuration:
   - protocol OTLP, `http/protobuf` unless the platform asks for `grpc`
   - endpoint from `OTEL_EXPORTER_OTLP_ENDPOINT`, never written in code
   - service identity from `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`
   - the OpenTelemetry semantic conventions it follows (the stable HTTP
     conventions for an HTTP service)
   - sampling: the SDK default (`parentbased_always_on`); the platform can
     change it with `OTEL_TRACES_SAMPLER` without a code change
   Do not describe the collector, its version, its processors or the backend.
   The platform owns the collector. It is not a requirement of this service.
   Well-Architected: FND03-BP01, FND03-BP02.
3. **Journeys.** Find the user journeys from the user stories, the
   requirements and the functional design. A journey is one thing a user or
   a caller does that must work, for example "place an order". Give each
   journey an id (`J1`, `J2`), a name, the entry point (HTTP route, message
   topic or scheduled job) and the stories it covers. Keep the list short:
   three to five journeys for a typical service. When the requirements keep
   a path out of traces (for example a health probe that the platform calls
   every few seconds), list it as a journey too and mark it **not traced**:
   Code Generation drops its spans with a sampler, and Observability
   Verification checks that no span arrives for it.
4. **Signals.** For each journey, list what the service must emit:
   - the entry span, named by the semantic conventions: for HTTP,
     `{method} {route}`, for example `POST /orders`
   - client spans for each call to a database, a queue or another service
   - the RED metrics, from the standard duration metric of the entry point:
     for HTTP, `http.server.request.duration`. Its count gives the rate and
     its `http.response.status_code` gives the errors. Do not ask for
     separate request or error counters.
   - logs: whether the journey writes a log line on its normal path, and if
     it does, that the line is structured and carries `trace_id` and
     `span_id`. A journey that changes state (create, reserve, release)
     usually logs it. A read or a probe usually does not: write "none per
     call". Do not ask for a log line only so that a check can see it.
   Add a business metric only when a story or a requirement asks for it.
   Mark each metric that an alarm, a dashboard or an SLO uses as
   **alerting**, and give the attributes the alarm reads (for example
   `orders.create.rejected`, alerting, `reason=store_full`). The service
   must export an alerting counter from startup, at 0, so that the alarm
   sees 0 and not missing data.
   Well-Architected: OPS01-BP01, OPS01-BP03 and OPS01-BP04 (spans),
   REL06-BP02 and REL06-BP07 (metrics and traces), OPS06-BP01 and
   REL06-BP03 (alerting metrics).
5. **Service Level Indicators.** For each journey, give a RED baseline:
   availability (successful requests divided by all requests) and latency
   (p95 duration), both from the entry point's duration metric. Use a target
   that an earlier stage already set (for example a response time in the
   intent or the requirements) and name where it came from. Only when no
   earlier stage set one, propose a starting target, for example 99.5% and
   500 ms. Mark each target as **proposed**. These SLIs come from the
   service's own metric, so they count only the requests that the service
   answered: when the service is down they have no data. Say this in the
   contract, and name the check that covers an outage (for example the
   platform's health probe).
   Well-Architected: OPS02-BP01, PERF01-BP03, REL11-BP07.

Present the journeys and the proposed targets to the person in the same
summary as the other NFR artifacts. The person confirms or changes them.
Write the confirmed values back to the contract, and mark them **confirmed**.

Do not name a vendor, a backend or an endpoint in the contract. The service
sends OTLP to a local collector, and the platform decides where the data goes.

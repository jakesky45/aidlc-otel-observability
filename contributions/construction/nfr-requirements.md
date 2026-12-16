---
target: nfr-requirements
plugin: otel-observability
adds:
  produces:
    - otel-observability-contract
  required_sections:
    - "Service Identity"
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
template. The contract is the single source for the telemetry of this
service: Code Generation instruments the code from it.

1. **Service Identity.** Give the OpenTelemetry resource attributes:
   `service.name` (lowercase, hyphenated, from the unit name),
   `service.namespace` (the system or product name) and
   `deployment.environment.name` (supplied at run time, not in code).
2. **Journeys.** Find the user journeys from the user stories, the
   requirements and the functional design. A journey is one thing a user or
   a caller does that must work, for example "place an order". Give each
   journey an id (`J1`, `J2`), a name, the entry point (HTTP route, message
   topic or scheduled job) and the stories it covers. Keep the list short:
   three to five journeys for a typical service.
3. **Signals.** For each journey, list what the service must emit:
   - one span for the entry point, named for the operation, for example
     `POST /orders`
   - child spans for each call to a database, a queue or another service
   - the RED metrics: request count, error count and duration
   - structured logs that carry `trace_id` and `span_id`
   Add a business metric only when a story or a requirement asks for it.
4. **Service Level Indicators.** For each journey, give a RED baseline:
   availability (successful requests divided by all requests) and latency
   (p95 duration). Propose a starting target for each, for example 99.5%
   and 500 ms. Mark each target as **proposed**.

Present the journeys and the proposed targets to the person in the same
summary as the other NFR artifacts. The person confirms or changes them.
Write the confirmed values back to the contract, and mark them **confirmed**.

Do not name a vendor, a backend or an endpoint in the contract. The service
sends OTLP to a local collector, and the platform decides where the data goes.

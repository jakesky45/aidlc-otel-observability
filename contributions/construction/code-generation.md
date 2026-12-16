---
target: code-generation
plugin: otel-observability
adds:
  consumes:
    - artifact: otel-observability-contract
      required: false
    - artifact: observability-design
      required: false
fragments:
  - anchor: after-step:1
    order: 100
  - anchor: after-step:4
    order: 100
---

## fragment: after-step:1

### Step 1b (otel-observability): Read the observability contract

If `otel-observability-contract.md` exists in
`<record>/construction/{unit-name}/nfr-requirements/`, read it, and read
`observability-design.md` from `<record>/construction/{unit-name}/nfr-design/`
if it exists. The contract is an input to the plan, the same as the
functional design.

When the contract exists, the plan must contain a step named
**Instrument with OpenTelemetry**. That step lists each journey (`J1`, `J2`)
and the spans, metrics and logs the contract gives for it.

## fragment: after-step:4

### Step 4b (otel-observability): Instrumentation rules for the developer

When the contract exists, also include these rules in the delegation prompt:

- Use only the OpenTelemetry API and SDK. Do not add a vendor SDK or a vendor
  agent, and do not call a metrics backend directly from the code.
- Send OTLP to a collector. Take the endpoint from the standard
  `OTEL_EXPORTER_OTLP_ENDPOINT` variable. Do not write an endpoint in code.
- Set the resource attributes from the contract's Service Identity with the
  standard variables `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`. Put
  them in the run configuration, not in code.
- For **Java**:
  - Use the OpenTelemetry Java agent (`-javaagent:opentelemetry-javaagent.jar`)
    for the automatic spans and metrics of HTTP servers, HTTP clients, JDBC
    and messaging. Add the agent to the run configuration (for example the
    start script, the Dockerfile or the systemd unit) and pin its version.
    Do not add the agent to the Maven or Gradle build of the application.
  - Do not write request counters, error counters or timers for the entry
    points. The agent emits `http.server.request.duration`, which gives the
    RED metrics.
  - For code that makes its own spans or metrics, add the dependency
    `io.opentelemetry:opentelemetry-api` and inject an `OpenTelemetry`
    instance (in Spring, one bean that returns `GlobalOpenTelemetry.get()`).
    Do not call `GlobalOpenTelemetry` inside business code. `@WithSpan` from
    `opentelemetry-instrumentation-annotations` is also fine for a journey
    step the agent does not see, but it works only when the agent runs.
  - Make each business metric that the contract asks for with a `Meter` from
    the injected instance. Follow the OpenTelemetry naming rules: lowercase,
    dot-separated, with a unit, for example `orders.created` with unit
    `{order}`.
  - Log through SLF4J with Logback or Log4j 2. The agent adds `trace_id` and
    `span_id` to the log context. Write logs as JSON.
- For other languages, use the OpenTelemetry SDK of that language and follow
  the same rules.
- Test the manual instrumentation in unit tests: use
  `opentelemetry-sdk-testing` (`OpenTelemetryExtension` for JUnit 5) and pass
  its `OpenTelemetry` instance to the code. Unit tests run without the agent,
  so they cannot see the agent's entry spans. Do not try to test those here.
- In `code-summary.md`, add a section **Telemetry** that lists, for each
  journey, the spans and metrics the code makes, and the run settings it needs.

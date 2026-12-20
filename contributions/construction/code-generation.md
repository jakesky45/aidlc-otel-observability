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
  - anchor: before-step:4
    order: 100
  - anchor: after-step:5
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

## fragment: before-step:4

### Step 3b (otel-observability): Instrumentation rules for the developer

When the contract exists, include these rules in the delegation prompt of
Step 4:

- Use only the OpenTelemetry API and SDK. Do not add a vendor SDK or a vendor
  agent, and do not call a metrics backend directly from the code.
- Send OTLP to a collector. Take the endpoint from the standard
  `OTEL_EXPORTER_OTLP_ENDPOINT` variable. Do not write an endpoint in code.
- Set the resource attributes from the contract's Service Identity with the
  standard variables `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`. Put
  them in the run configuration, not in code.
- For **Java**, first choose how the service is instrumented:
  - Use the approach that the NFR design or the tech stack decisions chose.
    Do not change it.
  - If no earlier stage chose, use the **OpenTelemetry Java agent**. Use the
    **OpenTelemetry Spring Boot starter** instead only for a reason the plan
    names, for example a GraalVM native image or a platform that cannot add
    a `-javaagent` flag.
  - Use one approach only. Never add both the agent and the starter.
- With the **Java agent**:
  - Add `-javaagent:opentelemetry-javaagent.jar` to the run configuration (for
    example the start script, the Dockerfile or the systemd unit) and pin its
    version. Do not add the agent to the Maven or Gradle build.
  - In Spring, give the code its `OpenTelemetry` instance from one bean that
    returns `GlobalOpenTelemetry.get()`.
- With the **Spring Boot starter**:
  - Add `io.opentelemetry.instrumentation:opentelemetry-spring-boot-starter`,
    with its version from the `opentelemetry-instrumentation-bom` BOM.
  - Configure it with the same standard `OTEL_*` variables. Inject the
    `OpenTelemetry` bean that the starter provides.
- With either approach:
  - Do not write request counters, error counters or timers for the entry
    points. The instrumentation emits `http.server.request.duration`, which
    gives the RED metrics.
  - For code that makes its own spans or metrics, use
    `io.opentelemetry:opentelemetry-api` through the injected `OpenTelemetry`
    instance. Do not call `GlobalOpenTelemetry` inside business code.
    `@WithSpan` is also fine for a journey step that the instrumentation does
    not see.
  - Make each business metric that the contract asks for with a `Meter` from
    the injected instance. Follow the OpenTelemetry naming rules: lowercase,
    dot-separated, with a unit, for example `orders.created` with unit
    `{order}`.
  - For each counter that the contract marks **alerting**, record `add(0)`
    once at startup, with each attribute set that the alarm reads (for
    example `reason=store_full`). An OpenTelemetry counter is exported only
    after its first measurement; without the 0, the alarm sees missing data.
    Do not do this for counters the contract does not mark alerting.
  - For each journey that the contract says is **not traced** (for example
    health probes), drop its SERVER spans with a sampler. Write one small
    `Sampler` class that returns `SamplingResult.drop()` for a SERVER span
    whose `url.path` equals the journey's path or starts with that path
    followed by `/`, and gives every other
    span to the configured sampler. Install it with
    `AutoConfigurationCustomizerProvider.addSamplerCustomizer(...)`, which
    wraps the configured sampler, so `OTEL_TRACES_SAMPLER` still works:
    - with the Spring Boot starter, as a `static` `@Bean` of type
      `AutoConfigurationCustomizerProvider`
    - with the Java agent, as an agent extension: a small jar with the same
      class and a `META-INF/services` entry for
      `AutoConfigurationCustomizerProvider`, loaded with
      `-Dotel.javaagent.extensions=<jar>` in the run configuration. Build
      the extension jar in the project's own build (a module of its own, or
      a second jar of the same build), so that Build and Test makes it, and
      copy it next to the agent in the run configuration. Its OpenTelemetry
      SDK dependencies are compile-only (Maven `provided`): the agent gives
      them at run time, so they are not a second instrumentation framework.
      Spring Boot's repackage puts `provided` dependencies into the
      application jar, with what they bring in (the whole SDK). So, in the
      same build, exclude each SDK artifact from `spring-boot-maven-plugin`,
      or build the extension in a module of its own. Keep the extension
      classes and their `META-INF/services` file out of the application
      jar. Observability Verification checks the application jar for SDK
      jars and the services file (`artifact.no_sdk`).
      Compile the extension against the SDK version that the pinned agent
      ships: import `io.opentelemetry.instrumentation:opentelemetry-instrumentation-bom`
      at the agent's version (it imports the matching `opentelemetry-bom`).
      With the Spring Boot parent, also set the `opentelemetry.version`
      property to that SDK version, because the parent manages an older one.
    The agent has no setting that excludes a URL path. Do not use the
    agent's declarative configuration file for this while the agent's
    support for it is experimental: it also stops the standard `OTEL_*`
    variables from setting the SDK.
  - Log through SLF4J with Logback or Log4j 2, as JSON. Make sure each log
    line carries `trace_id` and `span_id`.
  - When the contract names **Log fields** for a log line, write them, with
    exactly those keys, as key-value
    pairs (SLF4J `addKeyValue`). With Logback, the OTLP log records carry
    them only when the run configuration sets
    `OTEL_INSTRUMENTATION_LOGBACK_APPENDER_EXPERIMENTAL_CAPTURE_KEY_VALUE_PAIR_ATTRIBUTES=true`
    (the agent and the starter read the same setting). Copy the name
    exactly: the agent ignores a misspelt setting without an error, and the
    console log still shows the fields.
- For other languages, use the OpenTelemetry SDK of that language and follow
  the same rules.
- Test the manual instrumentation in unit tests: use
  `opentelemetry-sdk-testing` (`OpenTelemetryExtension` for JUnit 5) and pass
  its `OpenTelemetry` instance to the code.
- Do not build an OTLP receiver, a stand-in collector or a collector
  container in the test suite. Observability Verification checks the real
  OTLP export against its fixture collector. To test behaviour when the
  collector is down or comes back, give the SDK a test exporter that fails
  and then recovers.
- With the **Spring Boot starter**, also add one integration test for each
  journey that the unit builds. Start the application with an in-memory span
  exporter, call the entry point, and assert that a server span with the
  contract's name exists (for example `POST /orders`). Do not disable the
  SDK in this test.
- With the **Java agent**, unit and integration tests do not run the agent,
  so they cannot see its entry spans. Do not try to test those in the build.
  The verification stage checks them.
- Do not put raw request values in span or metric attributes, or in log
  fields: no request bodies, no messages built from input, and no ids of
  resources that were not found. Put an id of a person only where a
  requirement names it.
- When a value must not leave the service (for example a person's id in a
  query string or a header), keep it out of every signal, not only spans.
  The HTTP instrumentation records the same attributes (for example
  `url.query`) on the span and on the measurement of
  `http.server.request.duration`. An exemplar of that metric keeps the
  attributes that the metric does not, so a span processor that redacts the
  span does not change the exemplar. Redact the span (or drop the
  attribute), and also do one of these, and say which in the code summary:
  - Turn exemplars off as the service's default. With the Java agent, in
    the agent extension's `AutoConfigurationCustomizerProvider`, add
    `addPropertiesSupplier(() -> Map.of("otel.metrics.exemplar.filter", "always_off"))`.
    With the Spring Boot starter, set `otel.metrics.exemplar.filter:
    always_off` in `application.yaml`. An environment variable still
    overrides either. Do not set it only in the deployed environment:
    Observability Verification starts the jar without that environment, and
    must see the same telemetry.
  - Or keep the value from reaching the JVM, when exemplars must stay on:
    for example the proxy or load balancer in front of the service refuses
    or strips the query string. A 400 from a servlet filter or a controller
    is too late: the HTTP instrumentation records `url.query` when the
    request starts, before any of the service's code runs.

## fragment: after-step:5

### Step 5b (otel-observability): The Telemetry section of the code summary

When the contract exists, add a section **Telemetry** to `code-summary.md`.
It lists:

- for each journey, the spans and metrics the code makes, and the log fields
- the run settings the service needs (for example `OTEL_SERVICE_NAME`)
- a **local start command** without the agent, for example
  `java -jar target/app.jar`. Observability Verification uses this command.
  Do not give the command of the Dockerfile or the start script.
- the path of the application jar
- with the Java agent, the pinned agent version and the path of each agent
  extension jar that the build makes

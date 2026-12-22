---
target: infrastructure-design
plugin: otel-observability
adds:
  consumes:
    - artifact: otel-observability-contract
      required: false
fragments:
  - anchor: after-step:5
    order: 100
---

## fragment: after-step:5

### Step 5b (otel-observability): Keep the observability contract in step with the monitoring design

Do this step for each unit of work of kind `service` that has
`otel-observability-contract.md` in
`<record>/construction/{unit-name}/nfr-requirements/`. Skip it for other units.

NFR Requirements writes the contract before this stage decides the alarms.
This step closes that gap. The contract stays the single source for the
telemetry of the service.

1. **Use the contract's names.** In `monitoring-design.md`, each metric in
   **Metrics & KPIs**, **Alerts** and **SLIs / SLOs** that the service emits
   must use the metric name and the attribute names of the contract's
   **Signals** section. For request rate, errors and duration, use
   `http.server.request.duration` with its semantic-convention attributes
   (for example `http.response.status_code` and `http.route`). Do not invent
   new metric names for them.
2. **Find the gaps.** If an alarm, a dashboard or an SLO needs a metric or an
   attribute that is not in the contract, add it to the contract's
   **Signals** section. Give its name, its instrument, its unit and its
   attributes.
3. **Mark the alerting counters.** For each business counter that an alarm
   or an SLO in `monitoring-design.md` reads, mark it **alerting** in the
   contract's **Signals** section. Do not mark the instrumentation's own
   metrics (for example `http.server.request.duration`) alerting. Give the attribute values that the alarm filters on
   (for example `reason=store_full`) and name the alarm or the SLO that uses
   it. Code Generation records an alerting counter at 0 at startup with those
   attributes, so the alarm has data before the first event. Observability
   Verification always checks an alerting metric.
   When a post-deploy check must prove that an agent extension loaded, check
   what the extension does (for example no spans for the health path, or
   the alerting series at 0), not a log line: the agent writes no log line
   when it loads an extension.
4. **Check the SLIs.** Each SLI in `monitoring-design.md` must agree with the
   contract's **Service Level Indicators** section: the same target, the same
   window and the same metric. If `monitoring-design.md` is wrong, change it.
   If a confirmed contract value is wrong, do not change it yourself: ask
   the person, and mark the new value **confirmed** only after they agree.
   Availability is the requests without a 5xx status divided by all
   requests, never 1 minus the 5xx share. A latency alarm uses a bucket
   boundary of the duration histogram.
   A metric that this step adds to the contract is owned by Observability
   Verification.
5. **Say what changed.** In the completion summary, add a line
   "Observability contract: {N} metrics marked alerting, {M} added" or
   "Observability contract: no change". If the contract changed after Code
   Generation for this unit ran, say that Code Generation and Observability
   Verification must run again for this unit.

Do not put a collector configuration in the contract or in the monitoring
design. The collector belongs to the platform.

Two more rules for `infrastructure-specification.md` and the packaging:

- **The Java agent is not part of the Maven or Gradle build.** When the
  service uses the OpenTelemetry Java agent, do not list the agent jar as an
  output of the build, and do not add a build step that downloads it (for
  example `maven-dependency-plugin`). The image or the start script gets it
  at the pinned version (Code Generation's rule). An agent extension is an
  output of the project's build. In an existing service whose build already
  fetches the agent, report it as a finding and do not change it here.
- **Observability Verification owns its run.** Describe how the service runs
  in each deployed environment and locally, with its local dependencies (for
  example the database). For Observability Verification, do not attach the
  agent and do not set `OTEL_*_EXPORTER` or `OTEL_EXPORTER_OTLP_*`: the
  verify tool attaches the agent and sets the export itself. It takes the
  start command from the Telemetry section of the code summary.

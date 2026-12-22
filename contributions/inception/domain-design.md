---
target: domain-design
plugin: otel-observability
fragments:
  - anchor: after-step:4
    order: 100
---

## fragment: after-step:4

### Step 4b (otel-observability): Keep request telemetry out of the components

Check the component catalogue before you record the decisions.

- Do not add a component that counts requests, errors or durations, or a
  health component of the service's own. The OpenTelemetry HTTP
  instrumentation gives request rate, errors and duration
  (`http.server.request.duration`), and the framework's health endpoint
  serves health.
- A business count that an alarm needs (for example refusals by reason)
  is a responsibility of the component that makes the decision. Name that
  component. NFR Requirements gives its metric name and attributes in the
  observability contract.

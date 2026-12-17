# Observability contract: {unit-name}

## Service Identity

| Attribute | Value | Set by |
| --- | --- | --- |
| service.name | | run configuration |
| service.namespace | | run configuration |
| deployment.environment.name | | the environment, at run time |

## Telemetry Interface

| Item | Value |
| --- | --- |
| Protocol | OTLP, http/protobuf |
| Endpoint | from OTEL_EXPORTER_OTLP_ENDPOINT (set by the platform) |
| Service identity | OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES |
| Semantic conventions | stable HTTP conventions |
| Sampling | SDK default (parentbased_always_on); platform may change it with OTEL_TRACES_SAMPLER |

## Journeys

| Id | Journey | Entry point | Stories | Traced |
| --- | --- | --- | --- | --- |
| J1 | | | | yes |

## Signals

### J1

- Spans: entry span (for example POST /orders), client spans
- Metrics: http.server.request.duration (rate, errors, duration)
- Alerting metrics (exported from startup, at 0): name, attributes, the alarm or SLO that uses it
- Logs: a JSON line with trace_id and span_id when the journey changes state; "none per call" for a read or a probe

## Service Level Indicators

| Journey | Indicator | Target | Source | Status |
| --- | --- | --- | --- | --- |
| J1 | Availability | | | proposed |
| J1 | Latency (p95) | | | proposed |

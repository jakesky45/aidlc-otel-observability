# Observability contract: {unit-name}

## Service Identity

| Attribute | Value | Set by |
| --- | --- | --- |
| service.name | | run configuration |
| service.namespace | | run configuration |
| deployment.environment.name | | the environment, at run time |

## Journeys

| Id | Journey | Entry point | Stories |
| --- | --- | --- | --- |
| J1 | | | |

## Signals

### J1

- Spans:
- Metrics: request count, error count, duration
- Logs: JSON, with trace_id and span_id

## Service Level Indicators

| Journey | Indicator | Target | Status |
| --- | --- | --- | --- |
| J1 | Availability | 99.5% | proposed |
| J1 | Latency (p95) | 500 ms | proposed |

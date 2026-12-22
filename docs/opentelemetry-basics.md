# OpenTelemetry basics, for reading your contract

This guide is for people who use the plugin and do not know OpenTelemetry.
It explains each word that the contract, the code and the reports use, in
the order that the contract uses them. Each word has an example from a real
run (a parking-permits service, and a stock service with a nightly job).

You do not need to read this guide to use the plugin. Read it before you
approve your first contract at the NFR Requirements gate.

## What OpenTelemetry is

OpenTelemetry is an open standard for the data that a running service gives
about itself. It has three kinds of data, called **signals**: traces,
metrics and logs. The service sends them to a **collector**, and the
collector sends them on to the tools that store and show them (for example
Amazon CloudWatch, Amazon Managed Service for Prometheus, or Grafana).

Because the standard is open, the code does not change when the tools
change. Only the collector's configuration changes.

## Service identity

Every signal carries the name of the service that sent it.

- `service.name`: the name of the service, for example `parking-permits`.
- `service.namespace`: the group that it belongs to, for example
  `office-facilities`.
- `deployment.environment.name`: the environment, for example `prod`. The
  environment sets it, not the code.
- `service.instance.id`: one value for each running copy of the service.
  With two copies, an alarm can add their counts without mixing them up.

The run configuration sets these values (`OTEL_SERVICE_NAME` and
`OTEL_RESOURCE_ATTRIBUTES`), not the code.

## The telemetry interface

This is what the service gives to the platform, and nothing more.

- **OTLP** is the OpenTelemetry protocol: the format in which the service
  sends its signals.
- **The endpoint** is the address of the collector. The service reads it
  from `OTEL_EXPORTER_OTLP_ENDPOINT`. The platform sets it in each
  environment.
- **Semantic conventions** are the standard names for common data, for
  example `http.route` or `http.response.status_code`. Because every
  service uses the same names, one dashboard works for all of them.

The collector belongs to the platform. The contract never names a vendor or
a backend. That is why the same code works with CloudWatch today and with
another tool later.

## Journeys

A **journey** is one thing that a user or a system does with the service,
from start to end. The contract gives each one an id.

- `J1 Apply for a permit`, entry point `POST /v1/permits`.
- `J5 Nightly reorder run`, entry point "scheduled job, 02:00".
- `J2 Health probe`, entry point `GET /health`, **not traced**.

The load balancer calls the health probe every few seconds. A trace for
each call would cost money and hide the real requests, so the contract marks
it "not traced" and the verification proves that no trace is sent for it.

## Traces and spans

A **trace** is the record of one journey, for example one permit
application. It is made of **spans**. A span is one step, with its start,
its end, its result and some attributes.

- The **entry span** is the first span of the journey, for example
  `POST /v1/permits`. For a scheduled job it is a span that the job starts,
  for example `reorder run`.
- **Client spans** are the calls that the service makes, for example each
  database query.
- The **trace id** is the same on every span of one trace. It joins the
  steps together, and it joins the logs to the trace.

A trace answers "what happened in this one request, and where was the time
spent?"

## Metrics

A **metric** is a number that is measured again and again, for example
"how many requests per second" or "how long requests take".

- **RED** means Rate, Errors and Duration: the three metrics that every
  service needs. The instrumentation gives them from one metric,
  `http.server.request.duration`, so nobody writes them by hand.
- A **counter** is a metric that only goes up, for example the number of
  refused applications.
- An **attribute** splits a metric into series, for example
  `reason=car_park_full`. The contract lists the allowed attributes,
  because each new value makes a new series, and series cost money.

### Alerting counters

An **alerting counter** is a counter that an alarm reads. For example,
`parking.permit.refusals{reason=car_park_full}` raises an alarm for the
facilities team when the car park is full.

The service sends an alerting counter **at 0 from startup**. Without this,
the counter does not exist until the first refusal, and an alarm on it
cannot tell "no refusals" from "the service is not sending data". The
verification proves the 0 before the first journey.

A scheduled job uses the same idea. `stock.reorder.runs{outcome=failure}`
raises the failure alarm. The sum of both outcomes raises the "has not run
for 26 hours" alarm: if no run is counted in 26 hours, the job did not run.

## Logs

A **log record** is one line of text with fields, for example
`event=permit_granted outcome=granted date=2027-01-04`.

- Each log record of a journey carries the **trace id** of that journey. In
  the log tool you can go from a log line to its trace, and back.
- **Log fields** are key-value pairs, not words inside a sentence. A query
  can then count or filter them.
- Some journeys write **no log per call** (for example the health probe),
  so that the logs stay useful.

## Values that must not leave the service

Some values must never be in telemetry, for example a staff ID or a
password. The contract says which. Code Generation keeps them out, and the
verification sends test values and searches the whole export for them.

An **exemplar** is a sample that a metric keeps: one trace id, with some
attributes, for a point on a graph. An exemplar can keep an attribute that
the metric itself drops. So a value that is removed from a span can still
be in an exemplar. The plugin's rules and checks cover exemplars too.

## Service level indicators and objectives

- An **SLI** (service level indicator) is a measure of how well the service
  works for its users, for example "the share of permit applications
  answered without a server error".
- An **SLO** (service level objective) is the target for an SLI, for
  example "99.5 % over 30 days" or "p95 at or under 0.25 seconds".
- **p95** means that 95 % of requests are as fast as this or faster.
- The **error budget** is what the SLO allows to fail: with 99.5 %, 0.5 %
  of requests in 30 days.
- A **burn-rate alarm** fires when the service uses its error budget too
  fast, for example a month's budget in a few hours.

The SLIs count only requests that the service answered. A request that never
reached the service (for example because the load balancer was down) needs
a different check, from the platform.

## The Java agent and the Spring Boot starter

For Java, the plugin uses one of two ways to instrument the service.

- The **OpenTelemetry Java agent** is a jar that the JVM loads at start
  (`-javaagent:`). It instruments the frameworks and the libraries with no
  change to the build. This is the default.
- The **OpenTelemetry Spring Boot starter** is a dependency in the build.
  Use it for a named reason, for example a native image, or when the
  service already uses it.

The service never uses both, and never a vendor's agent beside them.

## Where to go next

- [What you get, and how to run it](what-you-get.md)
- [Use the plugin on a service that already exists](existing-services.md)
- [OpenTelemetry documentation](https://opentelemetry.io/docs/)

# Use the plugin on a service that already exists

AI-DLC works on existing code with a **feature** run. Reverse Engineering
reads the code first, and the later stages build on what is there. The
plugin works the same way: the contract keeps the service's name and its
journeys, and adds the new ones.

There are two cases.

## Case 1: add a feature, and get observability with it

Run AI-DLC as usual:

```text
/aidlc feature: Add a nightly reorder job to the existing stock-api service. ...
```

What the plugin does:

- **NFR Requirements** writes a contract that keeps the existing
  `service.name` and the existing journeys, and adds the new journeys and
  their signals.
- **Code Generation** keeps the way that the service is already
  instrumented. If the service uses the Spring Boot starter, it stays on the
  starter. It does not add a second framework.
- **Observability Verification** runs the existing journeys and the new
  ones, so a change that breaks old telemetry fails too.

This case is tested: two runs on an existing Spring Boot service with the
starter, one with a new HTTP route and one with a nightly job. See
[readiness.md](readiness.md).

## Case 2: add observability to a service that has none

Make observability the feature. For example:

```text
/aidlc feature: Add OpenTelemetry observability to the existing orders
service. Make every HTTP route a journey, trace requests and database calls,
add an alerting counter for refused orders, and keep the health probe
untraced. Do not change the behaviour of the service.
```

Name the things that matter to your team: the journeys that users care
about, the counters that an alarm must read, the values that must never be
in telemetry (for example customer ids), and the SLO targets you already
have.

This case is **not tested yet**. The rules are the same as in case 1, so it
should work. Check the contract with care at the NFR Requirements gate.

## What to check at each gate

- **Reverse Engineering:** it finds what the service already has. For
  example an OpenTelemetry dependency in the build, a `-javaagent:` in the
  Dockerfile or the start script, Micrometer metrics, or a vendor's agent.
- **NFR Requirements (the contract):**
  - `service.name` is the name that the service already uses in
    production. A new name breaks the existing dashboards and alarms.
  - Every route that users call is a journey. The health probe is a journey
    marked "not traced".
  - Each alarm that you already have, or want, reads an alerting counter.
  - The values that must stay out of telemetry are listed.
- **Code Generation:** the code summary names the way that it instruments
  the service (the Java agent, or the starter) and the reason.
- **Observability Verification:** PASS. A FAIL names the check and the
  place in the export.

## If the service already uses something else

- **A vendor's agent** (for example an APM agent from a monitoring
  vendor). The plugin's rule is the OpenTelemetry API and SDK only, with no
  vendor agent beside it. Two agents in one JVM conflict. Decide before the
  run whether the vendor agent goes, and say so in the intent. Most vendors
  accept OTLP, so the collector can still send the data to them.
- **Micrometer** (common in Spring Boot, through Actuator). The plugin does
  not remove it. The contract's metrics come from OpenTelemetry. If your
  dashboards read Micrometer metrics, say in the intent which ones must
  stay, and check that the contract does not count the same thing twice.
  This is not tested.
- **The OpenTelemetry starter or agent already.** The plugin keeps it.
  This is the tested case.
- **A different service name in each environment.** Give the contract one
  name, and set the environment with `deployment.environment.name`.

## What changes in production

Only the run configuration:

- `OTEL_EXPORTER_OTLP_ENDPOINT`: the address of the platform's collector
- `OTEL_SERVICE_NAME` and `OTEL_RESOURCE_ATTRIBUTES`: as the contract says
- on the Java agent path, the agent jar at the version that the build pins

If the service already sends telemetry, deploy to one environment first and
compare the old and the new data before you remove the old path.

## See also

- [OpenTelemetry basics, for reading your contract](opentelemetry-basics.md)
- [What you get, and how to run it](what-you-get.md)

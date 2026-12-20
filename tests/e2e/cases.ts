// cases.ts: the fixture cases that prove the verify tool's checks catch
// faults. Shared by negative.ts (one run of each case) and matrix.ts (many
// rounds across collector and instrumentation versions).

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { main, type Evidence, type VerifyPlan } from "../../tools/otel-observability-verify.ts";

export const ROOT = resolve(import.meta.dir, "../..");
export const APP = join(ROOT, "tests/fixtures/java-app");
// The agent cases give the verify tool start.java_agent, as a real plan
// does: the tool gets the agent from Maven Central and attaches it.
const EXTENSION = "target/agent/health-sampler.jar";
// The instrumentation version the fixture pom pins (the matrix passes others).
export const FIXTURE_OTEL_VERSION = /<opentelemetry-instrumentation\.version>([^<]+)</.exec(
  readFileSync(join(APP, "pom.xml"), "utf-8"),
)![1];
const JAVA = process.env.JAVA_HOME ? `${process.env.JAVA_HOME}/bin/java` : "java";

export interface Case {
  name: string;
  what: string;
  env?: Record<string, string>; // run configuration of this case
  jvm?: string; // extra JVM flags
  agent?: boolean; // run with start.java_agent
  extensions?: string[]; // agent extensions, relative to the app dir
  jar?: string; // the app jar; default fixture-app-agent.jar with the agent, else fixture-app.jar
  // J2 sends a test value in its query string, and the plan forbids it in
  // the export. The fixture does not redact it, so it leaks.
  queryValue?: string;
  mustFail: string[]; // exactly the required checks that must fail; empty means the run must PASS
}

export const CASES: Case[] = [
  { name: "good", what: "meets the contract", mustFail: [] },
  {
    name: "wrong-service-name",
    what: "the run configuration gives another service.name",
    env: { OTEL_SERVICE_NAME: "someone-else" },
    mustFail: ["identity.service.name"],
  },
  {
    name: "no-entry-span",
    what: "the Spring MVC instrumentation is off, so no journey has an entry span",
    jvm: "-Dotel.instrumentation.spring-webmvc.enabled=false",
    // The same instrumentation makes the duration metric and the log trace
    // context. With no SERVER span at all, J3's absence proves nothing.
    mustFail: ["J1.span", "J1.log_correlated", "J1.log_attributes", "J2.span", "J3.no_span", "metric.http.server.request.duration", "logs.trace_id"],
  },
  {
    name: "uncorrelated-logs",
    what: "J1 logs outside the request's trace",
    env: { FIXTURE_FAULT: "uncorrelated-logs" },
    mustFail: ["J1.log_correlated", "J1.log_attributes", "logs.trace_id"],
  },
  {
    name: "no-log-fields",
    what: "the run configuration does not turn on key-value capture, so J1's log record has no fields",
    env: { OTEL_INSTRUMENTATION_LOGBACK_APPENDER_EXPERIMENTAL_CAPTURE_KEY_VALUE_PAIR_ATTRIBUTES: "false" },
    mustFail: ["J1.log_attributes"],
  },
  {
    name: "wrong-namespace",
    what: "the run configuration gives another service.namespace",
    env: { OTEL_RESOURCE_ATTRIBUTES: "service.namespace=someone-else,deployment.environment.name=test" },
    mustFail: ["identity.service.namespace"],
  },
  {
    name: "traced-health",
    what: "health probes are traced",
    env: { FIXTURE_FAULT: "traced-health" },
    mustFail: ["J3.no_span"],
  },
  {
    name: "no-zero-init",
    what: "the alerting counter is not recorded at startup",
    env: { FIXTURE_FAULT: "no-zero-init" },
    mustFail: ["metric.fixture.items.rejected", "metric.fixture.items.rejected.series"],
  },
  {
    name: "nonzero-at-start",
    what: "the alerting counter starts at 1, not 0",
    env: { FIXTURE_FAULT: "nonzero-at-start" },
    mustFail: ["metric.fixture.items.rejected.series"],
  },
  // The same app and contract with the OpenTelemetry Java agent instead of the starter.
  { name: "agent-good", what: "meets the contract with the Java agent", agent: true, extensions: [EXTENSION], mustFail: [] },
  {
    name: "agent-no-extension",
    what: "the Java agent runs without the health sampler extension",
    agent: true,
    mustFail: ["J3.no_span"],
  },
  {
    name: "agent-no-zero-init",
    what: "with the Java agent, the alerting counter is not recorded at startup",
    agent: true,
    extensions: [EXTENSION],
    env: { FIXTURE_FAULT: "no-zero-init" },
    mustFail: ["metric.fixture.items.rejected", "metric.fixture.items.rejected.series"],
  },
  {
    name: "agent-and-starter",
    what: "the plan says the Java agent, but the build also has the Spring Boot starter",
    agent: true,
    extensions: [EXTENSION],
    jar: "fixture-app.jar",
    // The starter jar also carries the SDK, which the jar check sees.
    mustFail: ["identity.instrumentation", "artifact.no_sdk"],
  },
  {
    name: "agent-query-leak",
    what: "with the Java agent, a value the plan forbids leaves the service in the query string",
    agent: true,
    extensions: [EXTENSION],
    queryValue: "verify-secret-7",
    mustFail: ["export.no_forbidden_values"],
  },
  {
    name: "agent-query-redacted",
    what: "with the Java agent, the extension redacts url.query on the span and turns exemplars off (Code Generation's rule)",
    agent: true,
    extensions: [EXTENSION],
    env: { FIXTURE_REDACT: "query" },
    queryValue: "verify-secret-7",
    mustFail: [],
  },
];

// appDir holds target/fixture-app.jar, target/fixture-app-agent.jar and
// target/agent/ (the agent jar and the sampler extension).
export function planFor(c: Case, appDir: string = APP, otelVersion: string = FIXTURE_OTEL_VERSION): VerifyPlan {
  const jar = c.jar ?? (c.agent ? "fixture-app-agent.jar" : "fixture-app.jar");
  return {
    service: { name: "fixture-app", namespace: "fixture" },
    start: {
      command: `"${JAVA}" ${c.jvm ?? ""} -jar target/${jar}`,
      ...(c.agent ? { java_agent: { version: otelVersion, extensions: c.extensions ?? [] }, artifact: `target/${jar}` } : {}),
      cwd: appDir,
      env: {
        OTEL_SERVICE_NAME: "fixture-app",
        OTEL_RESOURCE_ATTRIBUTES: "service.namespace=fixture,deployment.environment.name=test",
        OTEL_INSTRUMENTATION_LOGBACK_APPENDER_EXPERIMENTAL_CAPTURE_KEY_VALUE_PAIR_ATTRIBUTES: "true",
        ...c.env,
      },
      base_url: "http://127.0.0.1:18081",
      ready_path: "/actuator/health",
      ready_timeout_seconds: 60,
    },
    journeys: [
      {
        id: "J1",
        name: "create an item",
        request: { method: "POST", path: "/items", body: { name: "widget" } },
        capture: { item_id: "id" },
        expect: { span_name: "POST /items", status: 201, log_correlated: true, log_attributes: ["outcome"] },
      },
      {
        id: "J2",
        name: "get the item",
        request: { method: "GET", path: `/items/{{item_id}}${c.queryValue ? `?note=${c.queryValue}` : ""}` },
        expect: { span_name: "GET /items/{id}", status: 200 },
      },
      {
        id: "J3",
        name: "health probe",
        request: { method: "GET", path: "/actuator/health" },
        expect: { no_span_path_prefix: "/actuator/health", status: 200 },
      },
    ],
    // fixture.items.rejected is alerting, so it is always required.
    metrics: ["http.server.request.duration", "fixture.items.rejected"],
    // add(0) at startup: the series is at 0 before the first journey.
    series: [{ metric: "fixture.items.rejected", attribute: "reason", values: ["full"] }],
    logs: { require_trace_id: true },
    ...(c.queryValue ? { forbidden_values: [c.queryValue] } : {}),
  };
}

// Runs one case with the verify tool. Returns what was wrong; empty means the
// case behaved as expected.
export async function runCase(
  c: Case,
  dir: string,
  opts: { appDir?: string; collectorVersion?: string; otelVersion?: string } = {},
): Promise<{ problems: string[]; failed: string[] }> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, `${JSON.stringify(planFor(c, opts.appDir, opts.otelVersion), null, 2)}\n`);
  const outPath = join(dir, "evidence.json");
  try {
    const flags = ["--plan", planPath, "--out", outPath];
    if (opts.collectorVersion) flags.push("--collector-version", opts.collectorVersion);
    await main(flags);
  } catch (err) {
    return { problems: [`the run did not finish: ${err instanceof Error ? err.message : String(err)}`], failed: [] };
  }
  const ev = JSON.parse(readFileSync(outPath, "utf-8")) as Evidence;
  const failed = ev.checks.filter((k) => k.required && !k.pass).map((k) => k.id);

  const problems: string[] = [];
  if (c.mustFail.length === 0) {
    if (!ev.pass) problems.push(`must PASS, but failed: ${failed.join(", ")}`);
  } else {
    if (ev.pass) problems.push("must FAIL, but passed");
    for (const id of c.mustFail) if (!failed.includes(id)) problems.push(`${id} must fail, but did not`);
    for (const id of failed) if (!c.mustFail.includes(id)) problems.push(`${id} failed, but must not`);
  }
  return { problems, failed };
}


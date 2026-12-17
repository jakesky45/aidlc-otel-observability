// negative.ts: prove that the verify tool's checks catch real faults.
//
// Runs the verify tool on the fixture app (tests/fixtures/java-app) once
// correctly and once for each fault. The good run must PASS. Each fault run
// must FAIL, on the checks named for it. This is an end-to-end test: it
// downloads the pinned fixture collector on the first run (cached after
// that) and starts the service, so it is not part of `bun test`.
//
// Usage (from the repo root, after `mvn -B package -DskipTests` in
// tests/fixtures/java-app):
//   bun tests/e2e/negative.ts [--only <case>]

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { main, type Evidence, type VerifyPlan } from "../../tools/otel-observability-verify.ts";

const ROOT = resolve(import.meta.dir, "../..");
const APP = join(ROOT, "tests/fixtures/java-app");
const OUT = join(ROOT, "tests/e2e/.out");
const JAVA = process.env.JAVA_HOME ? `${process.env.JAVA_HOME}/bin/java` : "java";

interface Case {
  name: string;
  what: string;
  env?: Record<string, string>; // run configuration of this case
  jvm?: string; // extra JVM flags
  mustFail: string[]; // exactly the required checks that must fail; empty means the run must PASS
}

const CASES: Case[] = [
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
    // The same instrumentation makes the duration metric and the log trace context.
    mustFail: ["J1.span", "J1.log_correlated", "J2.span", "metric.http.server.request.duration", "logs.trace_id"],
  },
  {
    name: "uncorrelated-logs",
    what: "J1 logs outside the request's trace",
    env: { FIXTURE_FAULT: "uncorrelated-logs" },
    mustFail: ["J1.log_correlated", "logs.trace_id"],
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
    mustFail: ["metric.fixture.items.rejected"],
  },
];

function planFor(c: Case): VerifyPlan {
  return {
    service: { name: "fixture-app", namespace: "fixture" },
    start: {
      command: `"${JAVA}" ${c.jvm ?? ""} -jar target/fixture-app.jar`,
      cwd: APP,
      env: {
        OTEL_SERVICE_NAME: "fixture-app",
        OTEL_RESOURCE_ATTRIBUTES: "service.namespace=fixture,deployment.environment.name=test",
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
        expect: { span_name: "POST /items", status: 201, log_correlated: true },
      },
      {
        id: "J2",
        name: "get the item",
        request: { method: "GET", path: "/items/{{item_id}}" },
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
    logs: { require_trace_id: true },
  };
}

async function run(c: Case): Promise<string[]> {
  const dir = join(OUT, c.name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, `${JSON.stringify(planFor(c), null, 2)}\n`);
  const outPath = join(dir, "evidence.json");
  try {
    await main(["--plan", planPath, "--out", outPath]);
  } catch (err) {
    return [`the run did not finish: ${err instanceof Error ? err.message : String(err)}`];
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
  return problems;
}

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : undefined;
const results: { c: Case; problems: string[] }[] = [];
for (const c of CASES.filter((k) => !only || k.name === only)) {
  process.stdout.write(`\n=== ${c.name}: ${c.what}\n`);
  results.push({ c, problems: await run(c) });
}
process.stdout.write("\n=== Summary\n");
for (const { c, problems } of results) {
  process.stdout.write(`${problems.length ? "WRONG" : "OK   "}  ${c.name}${problems.length ? `: ${problems.join("; ")}` : ""}\n`);
}
const wrong = results.filter((r) => r.problems.length).length;
process.stdout.write(`\n${wrong === 0 ? "OK" : "WRONG"}: ${results.length - wrong} of ${results.length} cases behaved as expected.\n`);
process.exit(wrong === 0 ? 0 : 1);

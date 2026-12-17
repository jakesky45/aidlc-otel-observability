// Unit tests for the verify tool's checks. They use captured OTLP JSON lines
// shaped like the collector's file exporter output, so they need no collector.
import { describe, expect, test } from "bun:test";
import { collectorConfig, evaluate, fill, parseCaptured, pick, type VerifyPlan } from "../tools/otel-observability-verify.ts";

const res = (name: string, ns = "orders") => ({
  attributes: [
    { key: "service.name", value: { stringValue: name } },
    { key: "service.namespace", value: { stringValue: ns } },
  ],
});

const line = (o: unknown) => JSON.stringify(o);

const traces = (name: string, spans: { name: string; kind: number | string; path: string; traceId?: string }[]) =>
  line({
    resourceSpans: [
      {
        resource: res(name),
        scopeSpans: [
          {
            spans: spans.map((s) => ({
              name: s.name,
              kind: s.kind,
              traceId: s.traceId ?? "",
              attributes: [{ key: "url.path", value: { stringValue: s.path } }],
            })),
          },
        ],
      },
    ],
  });

const metrics = (name: string, names: string[]) =>
  line({ resourceMetrics: [{ resource: res(name), scopeMetrics: [{ metrics: names.map((n) => ({ name: n })) }] }] });

const logs = (name: string, traceIds: string[]) =>
  line({ resourceLogs: [{ resource: res(name), scopeLogs: [{ logRecords: traceIds.map((t) => ({ traceId: t })) }] }] });

const plan: VerifyPlan = {
  service: { name: "orders-api", namespace: "orders" },
  start: { command: "true", base_url: "http://127.0.0.1:1", ready_path: "/" },
  journeys: [
    { id: "J1", request: { method: "POST", path: "/orders" }, expect: { span_name: "POST /orders", status: 201 } },
    { id: "J4", request: { method: "GET", path: "/actuator/health/liveness" }, expect: { no_span_path_prefix: "/actuator/health" } },
  ],
  metrics: ["http.server.request.duration", "orders.store.size"],
  logs: { require_trace_id: true },
};

const failed = (checks: ReturnType<typeof evaluate>) => checks.filter((c) => c.required && !c.pass).map((c) => c.id);

describe("evaluate", () => {
  test("a service that meets the contract passes every check", () => {
    const cap = parseCaptured(
      [
        traces("orders-api", [{ name: "POST /orders", kind: 2, path: "/orders" }]),
        metrics("orders-api", ["http.server.request.duration", "orders.store.size", "jvm.cpu.time"]),
        logs("orders-api", ["5dab87bb549b0bbd642c12ba208d50d1"]),
      ].join("\n"),
    );
    expect(failed(evaluate(plan, cap, { J1: 201, J4: 200 }))).toEqual([]);
  });

  test("the span kind may be the enum name", () => {
    const cap = parseCaptured(traces("orders-api", [{ name: "POST /orders", kind: "SPAN_KIND_SERVER", path: "/orders" }]));
    const span = evaluate(plan, cap, {}).find((c) => c.id === "J1.span");
    expect(span?.pass).toBe(true);
  });

  test("a missing or renamed entry span fails and names what was seen", () => {
    const cap = parseCaptured(traces("orders-api", [{ name: "POST", kind: 2, path: "/orders" }]));
    const span = evaluate(plan, cap, {}).find((c) => c.id === "J1.span");
    expect(span?.pass).toBe(false);
    expect(span?.detail).toContain('SERVER spans seen: POST');
  });

  test("a CLIENT span with the right name does not count", () => {
    const cap = parseCaptured(traces("orders-api", [{ name: "POST /orders", kind: 3, path: "/orders" }]));
    expect(evaluate(plan, cap, {}).find((c) => c.id === "J1.span")?.pass).toBe(false);
  });

  test("a traced health probe fails the no-span check", () => {
    const cap = parseCaptured(traces("orders-api", [{ name: "GET /actuator/health/liveness", kind: 2, path: "/actuator/health/liveness" }]));
    expect(failed(evaluate(plan, cap, {}))).toContain("J4.no_span");
  });

  test("a wrong service name fails the identity check", () => {
    const cap = parseCaptured(metrics("unknown_service:java", ["http.server.request.duration"]));
    const id = evaluate(plan, cap, {}).find((c) => c.id === "identity.service.name");
    expect(id?.pass).toBe(false);
    expect(id?.detail).toContain("unknown_service:java");
  });

  test("no telemetry at all fails identity", () => {
    const id = evaluate(plan, parseCaptured(""), {}).find((c) => c.id === "identity.service.name");
    expect(id).toMatchObject({ pass: false, detail: "no telemetry arrived" });
  });

  test("a missing metric fails", () => {
    const cap = parseCaptured(metrics("orders-api", ["http.server.request.duration"]));
    expect(failed(evaluate(plan, cap, {}))).toContain("metric.orders.store.size");
  });

  test("a wrong HTTP status fails", () => {
    expect(failed(evaluate(plan, parseCaptured(""), { J1: 500 }))).toContain("J1.status");
  });

  test("no log records is reported but not required", () => {
    const cap = parseCaptured(metrics("orders-api", []));
    const logCheck = evaluate(plan, cap, {}).find((c) => c.id === "logs.trace_id");
    expect(logCheck).toMatchObject({ pass: false, required: false });
  });

  test("log records without a trace id fail", () => {
    const cap = parseCaptured(logs("orders-api", ["", "00000000000000000000000000000000"]));
    expect(evaluate(plan, cap, {}).find((c) => c.id === "logs.trace_id")).toMatchObject({ pass: false, required: true });
  });

  test("a partial last line is ignored", () => {
    const cap = parseCaptured(`${metrics("orders-api", ["orders.store.size"])}\n{"resourceSpans":[`);
    expect(cap.metricNames.has("orders.store.size")).toBe(true);
  });
});

describe("lessons from the first real run (0.2.1)", () => {
  const T1 = "5dab87bb549b0bbd642c12ba208d50d1";
  const T2 = "2e5c05c6e1b74221cdb46af05085fc5b";
  const corr: VerifyPlan = {
    ...plan,
    journeys: [{ id: "J1", request: { method: "POST", path: "/orders" }, expect: { span_name: "POST /orders", log_correlated: true } }],
    metrics: [],
    logs: undefined,
  };

  test("log correlation passes only when a log record carries the journey's own trace id", () => {
    const good = parseCaptured([traces("orders-api", [{ name: "POST /orders", kind: 2, path: "/orders", traceId: T1 }]), logs("orders-api", [T1])].join("\n"));
    expect(evaluate(corr, good, {}).find((c) => c.id === "J1.log_correlated")?.pass).toBe(true);
    // A log line from some other trace does not count.
    const other = parseCaptured([traces("orders-api", [{ name: "POST /orders", kind: 2, path: "/orders", traceId: T1 }]), logs("orders-api", [T2])].join("\n"));
    expect(evaluate(corr, other, {}).find((c) => c.id === "J1.log_correlated")?.pass).toBe(false);
  });

  test("an optional metric that is absent is reported, never failed", () => {
    const p: VerifyPlan = { ...plan, journeys: [], logs: undefined, metrics: [], metrics_optional: ["orders.create.rejected"] };
    const c = evaluate(p, parseCaptured(metrics("orders-api", ["orders.store.size"])), {}).find((x) => x.id === "metric.orders.create.rejected");
    expect(c).toMatchObject({ pass: false, required: false });
  });

  test("a later journey can use a value captured from an earlier response", () => {
    const vars = { order_id: String(pick({ id: "43978107-e8b9", status: "CREATED" }, "id")) };
    expect(fill("/orders/{{order_id}}", vars)).toBe("/orders/43978107-e8b9");
    expect(fill({ ref: "{{order_id}}", n: 2 }, vars)).toEqual({ ref: "43978107-e8b9", n: 2 });
    expect(pick({ a: { b: 7 } }, "a.b")).toBe(7);
  });

  test("an uncaptured name is an error, not an empty string", () => {
    expect(() => fill("/orders/{{missing}}", {})).toThrow("{{missing}}");
  });
});

describe("collectorConfig", () => {
  test("receives OTLP/HTTP on the given port and writes JSON to the file", () => {
    const cfg = collectorConfig(4318, "/tmp/x/captured.jsonl");
    expect(cfg).toContain("endpoint: 127.0.0.1:4318");
    expect(cfg).toContain('path: "/tmp/x/captured.jsonl"');
    expect(cfg).toContain("format: json");
    for (const p of ["traces", "metrics", "logs"]) expect(cfg).toContain(`    ${p}:\n      receivers: [otlp]\n      exporters: [file]`);
  });
});

import { evidencePathFor, judge } from "../tools/aidlc-sensor-otel-contract-signals.ts";

describe("otel-contract-signals sensor", () => {
  test("acts on the evidence file and on the report beside it, and nothing else", () => {
    expect(evidencePathFor("/r/otel-observability-evidence.json")).toBe("/r/otel-observability-evidence.json");
    expect(evidencePathFor("/r/otel-observability-verification.md")).toBe("/r/otel-observability-evidence.json");
    expect(evidencePathFor("/r/code-summary.md")).toBeNull();
  });
  test("reports only failed required checks", () => {
    const r = judge({
      checks: [
        { id: "J1.span", pass: false, required: true, detail: "missing" },
        { id: "logs.trace_id", pass: false, required: false, detail: "not observed" },
        { id: "metric.x", pass: true, required: true, detail: "exported" },
      ],
    });
    expect(r).toEqual({ pass: false, findings_count: 1, failed: ["J1.span: missing"] });
  });
});

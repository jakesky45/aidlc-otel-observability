// otel-observability-verify.ts: prove that a running service meets its
// observability contract (otel-observability plugin).
//
// The tool:
//   1. gets the fixture collector (the core `otelcol` distribution, pinned
//      version, checked against its published SHA-256)
//   2. starts it with a fixed config: an OTLP receiver in, the file exporter out
//   3. starts the service with the standard OTEL_* variables pointing at it;
//      for the Java agent path, it also gets the pinned agent version from
//      Maven Central (checked against its SHA-256) and attaches it with
//      JAVA_TOOL_OPTIONS
//   4. sends one request for each journey in the verify plan
//   5. stops both, reads what the collector captured, and checks it against
//      the plan (service identity, entry spans, metrics, log correlation)
//   6. writes otel-observability-evidence.json
//
// The fixture collector is a test fixture of this plugin. It is NOT the
// platform's collector and says nothing about it. The service only has to
// meet its Telemetry Interface: OTLP to the endpoint in
// OTEL_EXPORTER_OTLP_ENDPOINT.
//
// Self-contained: no import of AI-DLC's own libraries, because a plugin tool
// ships on its own. Needs only Bun, `tar` and network access for the first
// download (the collector and the agent are cached after that).
//
// Usage:
//   bun otel-observability-verify.ts --plan <verify-plan.json> --out <evidence.json>
//        [--collector-version 0.167.0] [--cache-dir <dir>]

import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const PLUGIN_VERSION = "0.2.16";
// The fixture collector version. Move it on with plugin releases, after the
// tests pass on the new version.
export const PINNED_COLLECTOR_VERSION = "0.167.0";

// ---------------------------------------------------------------- plan types

export interface Journey {
  id: string; // J1, J2 ...
  name?: string;
  // `path` and string values in `body` may use {{name}} for a value captured
  // from an earlier journey's response.
  request: { method: string; path: string; body?: unknown; headers?: Record<string, string> };
  // Values to keep from this journey's JSON response, for later journeys:
  // name -> dot path, for example { "order_id": "id" }.
  capture?: Record<string, string>;
  expect: {
    span_name?: string; // a SERVER span with this name must exist
    no_span_path_prefix?: string; // no SERVER span may have a url.path with this prefix
    status?: number; // optional expected HTTP status
    log_correlated?: boolean; // a log record must carry the trace id of this journey's span
    // Attribute keys that a log record with this journey's trace id must
    // carry (the log fields the contract names), for example ["outcome"].
    log_attributes?: string[];
  };
}

export interface VerifyPlan {
  service: { name: string; namespace?: string };
  start: {
    command: string; // run with `sh -c`
    cwd?: string; // relative to the plan file's directory, or absolute
    env?: Record<string, string>; // the run settings from the run configuration
    base_url: string; // for example http://127.0.0.1:18080
    ready_path: string; // for example /actuator/health/readiness
    ready_timeout_seconds?: number;
    // The Java agent path: the agent version that the run configuration pins
    // (for example in the Dockerfile) and the agent extensions the build
    // makes (paths relative to cwd). The tool attaches them; the command
    // must not carry its own -javaagent.
    java_agent?: { version: string; extensions?: string[] };
  };
  journeys: Journey[];
  metrics?: string[]; // metric names that must be exported: only those the journeys exercise
  metrics_optional?: string[]; // reported when absent, never failed (for example error-path counters)
  // Series that must be exported at 0 before the first journey: one per value
  // of an attribute. This proves add(0) at startup for an alerting counter.
  series?: { metric: string; attribute: string; values: string[] }[];
  logs?: { require_trace_id?: boolean };
}

// ------------------------------------------------------------ evidence types

export interface Check {
  id: string;
  pass: boolean;
  required: boolean;
  detail: string;
}

export interface Evidence {
  version: 1;
  plugin_version: string;
  collector: { distribution: "otelcol"; version: string; sha256: string };
  java_agent?: { version: string; sha256: string; extensions: string[] };
  started_at: string;
  pass: boolean;
  findings_count: number;
  checks: Check[];
  counts: { spans: number; metrics: number; log_records: number };
}

// ------------------------------------------------------- reading OTLP JSON

// The file exporter writes one OTLP JSON export request per line. These are
// the few fields the checks need.
type KeyValue = { key: string; value: Record<string, unknown> };
interface Captured {
  resources: Record<string, string>[];
  spans: { name: string; kind: number; traceId: string; attrs: Record<string, string> }[];
  metricNames: Set<string>;
  // Data points per metric, in export order (one entry per export line).
  metricPoints: Map<string, { attrs: Record<string, string>; value: number | null }[][]>;
  logs: { traceId: string; attrs: Record<string, string> }[];
}

function attrValue(v: Record<string, unknown>): string {
  for (const k of ["stringValue", "intValue", "doubleValue", "boolValue"]) {
    if (k in v) return String(v[k]);
  }
  return JSON.stringify(v);
}

function attrMap(list: KeyValue[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const kv of list ?? []) out[kv.key] = attrValue(kv.value ?? {});
  return out;
}

// OTLP JSON may give the span kind as a number (2) or an enum name.
function spanKind(k: unknown): number {
  if (typeof k === "number") return k;
  const names = ["SPAN_KIND_UNSPECIFIED", "SPAN_KIND_INTERNAL", "SPAN_KIND_SERVER", "SPAN_KIND_CLIENT"];
  const i = names.indexOf(String(k));
  return i >= 0 ? i : 0;
}

export function parseCaptured(jsonl: string): Captured {
  const c: Captured = { resources: [], spans: [], metricNames: new Set(), metricPoints: new Map(), logs: [] };
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    let doc: any;
    try {
      doc = JSON.parse(line);
    } catch {
      continue; // a partial last line: ignore it
    }
    for (const rs of doc.resourceSpans ?? []) {
      c.resources.push(attrMap(rs.resource?.attributes));
      for (const ss of rs.scopeSpans ?? []) {
        for (const s of ss.spans ?? []) {
          c.spans.push({ name: s.name, kind: spanKind(s.kind), traceId: s.traceId ?? "", attrs: attrMap(s.attributes) });
        }
      }
    }
    for (const rm of doc.resourceMetrics ?? []) {
      c.resources.push(attrMap(rm.resource?.attributes));
      for (const sm of rm.scopeMetrics ?? []) {
        for (const m of sm.metrics ?? []) {
          c.metricNames.add(m.name);
          const body = m.sum ?? m.gauge ?? m.histogram ?? m.exponentialHistogram ?? {};
          const points = (body.dataPoints ?? []).map((dp: any) => ({
            attrs: attrMap(dp.attributes),
            value: dp.asInt !== undefined ? Number(dp.asInt) : dp.asDouble !== undefined ? Number(dp.asDouble) : null,
          }));
          const list = c.metricPoints.get(m.name) ?? [];
          list.push(points);
          c.metricPoints.set(m.name, list);
        }
      }
    }
    for (const rl of doc.resourceLogs ?? []) {
      c.resources.push(attrMap(rl.resource?.attributes));
      for (const sl of rl.scopeLogs ?? []) for (const r of sl.logRecords ?? []) c.logs.push({ traceId: r.traceId ?? "", attrs: attrMap(r.attributes) });
    }
  }
  return c;
}

// ------------------------------------------------------------------ checks

const SERVER = 2;
// telemetry.distro.name that the OpenTelemetry Java agent sets.
export const JAVA_AGENT_DISTRO = "opentelemetry-java-instrumentation";

// `atStart` is the telemetry exported before the first journey. When it is
// given, the series check reads it and requires each value at 0.
export function evaluate(plan: VerifyPlan, cap: Captured, statuses: Record<string, number>, atStart?: Captured): Check[] {
  const checks: Check[] = [];

  // Service identity: every resource that sent data must carry the
  // contract's service.name (and service.namespace when the plan gives one).
  const names = [...new Set(cap.resources.map((r) => r["service.name"] ?? "(none)"))];
  checks.push({
    id: "identity.service.name",
    required: true,
    pass: cap.resources.length > 0 && names.length === 1 && names[0] === plan.service.name,
    detail: cap.resources.length === 0 ? "no telemetry arrived" : `found ${names.join(", ")}`,
  });
  // The Java agent path: every resource must come from the agent, at the
  // pinned version. This fails when the agent did not attach, or when a
  // second instrumentation (for example the Spring Boot starter) sends too.
  const agent = plan.start.java_agent;
  if (agent) {
    const distros = [
      ...new Set(cap.resources.map((r) => `${r["telemetry.distro.name"] ?? "(none)"} ${r["telemetry.distro.version"] ?? "(none)"}`)),
    ];
    const want = `${JAVA_AGENT_DISTRO} ${agent.version}`;
    checks.push({
      id: "identity.instrumentation",
      required: true,
      pass: cap.resources.length > 0 && distros.length === 1 && distros[0] === want,
      detail: cap.resources.length === 0 ? "no telemetry arrived" : `expected ${want}, found ${distros.join(", ")}`,
    });
  }
  if (plan.service.namespace) {
    const ns = [...new Set(cap.resources.map((r) => r["service.namespace"] ?? "(none)"))];
    checks.push({
      id: "identity.service.namespace",
      required: true,
      pass: ns.length === 1 && ns[0] === plan.service.namespace,
      detail: `found ${ns.join(", ")}`,
    });
  }

  for (const j of plan.journeys) {
    const status = statuses[j.id];
    if (j.expect.status !== undefined) {
      checks.push({
        id: `${j.id}.status`,
        required: true,
        pass: status === j.expect.status,
        detail: `expected ${j.expect.status}, got ${status ?? "no response"}`,
      });
    }
    if (j.expect.span_name) {
      const hit = cap.spans.find((s) => s.kind === SERVER && s.name === j.expect.span_name);
      const servers = [...new Set(cap.spans.filter((s) => s.kind === SERVER).map((s) => s.name))];
      checks.push({
        id: `${j.id}.span`,
        required: true,
        pass: Boolean(hit),
        detail: hit
          ? `SERVER span "${j.expect.span_name}" found`
          : `no SERVER span "${j.expect.span_name}"; SERVER spans seen: ${servers.join(", ") || "none"}`,
      });
    }
    if (j.expect.log_correlated && j.expect.span_name) {
      const traceIds = new Set(cap.spans.filter((s) => s.kind === SERVER && s.name === j.expect.span_name).map((s) => s.traceId));
      const hits = cap.logs.filter((l) => l.traceId && traceIds.has(l.traceId)).length;
      checks.push({
        id: `${j.id}.log_correlated`,
        required: true,
        pass: hits > 0,
        detail:
          traceIds.size === 0
            ? "no span to correlate with"
            : hits > 0
              ? `${hits} log record(s) carry the trace id of "${j.expect.span_name}"`
              : `no log record carries the trace id of "${j.expect.span_name}"`,
      });
    }
    if (j.expect.log_attributes?.length && j.expect.span_name) {
      const traceIds = new Set(cap.spans.filter((s) => s.kind === SERVER && s.name === j.expect.span_name).map((s) => s.traceId));
      const records = cap.logs.filter((l) => l.traceId && traceIds.has(l.traceId));
      const want = j.expect.log_attributes;
      const full = records.find((r) => want.every((k) => k in r.attrs));
      const seen = [...new Set(records.flatMap((r) => Object.keys(r.attrs)))].sort();
      checks.push({
        id: `${j.id}.log_attributes`,
        required: true,
        pass: Boolean(full),
        detail: full
          ? `a log record of "${j.expect.span_name}" carries ${want.join(", ")}`
          : records.length === 0
            ? `no log record carries the trace id of "${j.expect.span_name}"`
            : `no log record of "${j.expect.span_name}" carries all of ${want.join(", ")}; attributes seen: ${seen.join(", ") || "none"}`,
      });
    }
    if (j.expect.no_span_path_prefix) {
      const prefix = j.expect.no_span_path_prefix;
      const leaked = cap.spans.filter((s) => s.kind === SERVER && (s.attrs["url.path"] ?? "").startsWith(prefix));
      checks.push({
        id: `${j.id}.no_span`,
        required: true,
        pass: leaked.length === 0,
        detail: leaked.length === 0 ? `no SERVER span under ${prefix}` : `${leaked.length} SERVER span(s) under ${prefix}`,
      });
    }
  }

  for (const m of plan.metrics ?? []) {
    checks.push({
      id: `metric.${m}`,
      required: true,
      pass: cap.metricNames.has(m),
      detail: cap.metricNames.has(m) ? "exported" : "not exported",
    });
  }

  for (const m of plan.metrics_optional ?? []) {
    checks.push({
      id: `metric.${m}`,
      required: false,
      pass: cap.metricNames.has(m),
      detail: cap.metricNames.has(m) ? "exported" : "not exported (optional: no journey exercises it)",
    });
  }

  for (const sr of plan.series ?? []) {
    const id = `metric.${sr.metric}.series`;
    const source = atStart ?? cap;
    const where = atStart ? "before the first journey" : "in the first export";
    const exports = source.metricPoints.get(sr.metric) ?? [];
    if (exports.length === 0) {
      checks.push({ id, required: true, pass: false, detail: `not exported ${where}` });
      continue;
    }
    // Before the first journey, the latest export is the fullest; otherwise
    // only the first export shows what the service recorded at startup.
    const points = atStart ? exports[exports.length - 1] : exports[0];
    const seen = new Map<string, number | null>();
    for (const p of points) if (sr.attribute in p.attrs) seen.set(p.attrs[sr.attribute], p.value);
    const missing = sr.values.filter((v) => !seen.has(v));
    const notZero = atStart ? sr.values.filter((v) => seen.has(v) && seen.get(v) !== 0) : [];
    const shown = sr.values
      .filter((v) => seen.has(v))
      .map((v) => `${sr.attribute}=${v} (${seen.get(v)})`)
      .join(", ");
    const problems = [
      ...(missing.length ? [`no series for ${missing.map((v) => `${sr.attribute}=${v}`).join(", ")}`] : []),
      ...(notZero.length ? [`not 0: ${notZero.map((v) => `${sr.attribute}=${v}`).join(", ")}`] : []),
    ];
    checks.push({
      id,
      required: true,
      pass: problems.length === 0,
      detail: problems.length === 0 ? `${where}: ${shown}` : `${where}: ${problems.join("; ")}${shown ? `; seen ${shown}` : ""}`,
    });
  }

  if (plan.logs?.require_trace_id) {
    const withTrace = cap.logs.filter((l) => l.traceId && !/^0+$/.test(l.traceId)).length;
    checks.push({
      id: "logs.trace_id",
      // With no log records at all there is nothing to judge: report it, but
      // do not fail the run on it. A record without a trace id does fail.
      required: cap.logs.length > 0,
      pass: withTrace > 0,
      detail:
        cap.logs.length === 0
          ? "not observed: the service sent no log records during the journeys"
          : `${withTrace} of ${cap.logs.length} log records carry a trace id`,
    });
  }
  return checks;
}

// ------------------------------------------------------- the fixture collector

export function collectorConfig(httpPort: number, outFile: string): string {
  // JSON lines, one export request per line. The collector's own telemetry is
  // off, so it opens no extra port.
  return `receivers:
  otlp:
    protocols:
      http:
        endpoint: 127.0.0.1:${httpPort}
exporters:
  file:
    path: ${JSON.stringify(outFile)}
    format: json
service:
  telemetry:
    metrics:
      level: none
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [file]
    metrics:
      receivers: [otlp]
      exporters: [file]
    logs:
      receivers: [otlp]
      exporters: [file]
`;
}

function platformParts(): { os: string; arch: string } {
  const os = process.platform === "darwin" ? "darwin" : process.platform === "linux" ? "linux" : "";
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : "";
  if (!os || !arch) throw new Error(`no fixture collector for ${process.platform}/${process.arch}`);
  return { os, arch };
}

async function ensureCollector(version: string, cacheDir: string): Promise<{ bin: string; sha256: string }> {
  const { os, arch } = platformParts();
  const asset = `otelcol_${version}_${os}_${arch}.tar.gz`;
  const dir = join(cacheDir, `otelcol-${version}-${os}-${arch}`);
  const bin = join(dir, "otelcol");
  const shaFile = join(dir, `${asset}.sha256`);
  if (existsSync(bin) && existsSync(shaFile)) return { bin, sha256: readFileSync(shaFile, "utf-8").trim() };

  mkdirSync(dir, { recursive: true });
  const base = `https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v${version}`;
  const shaRes = await fetch(`${base}/${asset}.sha256`);
  if (!shaRes.ok) throw new Error(`cannot download ${asset}.sha256: HTTP ${shaRes.status}`);
  const expected = (await shaRes.text()).trim().split(/\s+/)[0].toLowerCase();

  const tarRes = await fetch(`${base}/${asset}`);
  if (!tarRes.ok) throw new Error(`cannot download ${asset}: HTTP ${tarRes.status}`);
  const bytes = Buffer.from(await tarRes.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) throw new Error(`${asset}: SHA-256 mismatch (expected ${expected}, got ${actual})`);

  const tarPath = join(dir, asset);
  writeFileSync(tarPath, bytes);
  const tar = Bun.spawnSync(["tar", "-xzf", tarPath, "-C", dir, "otelcol"]);
  if (tar.exitCode !== 0) throw new Error(`cannot unpack ${asset}: ${tar.stderr.toString()}`);
  writeFileSync(shaFile, `${actual}\n`);
  return { bin, sha256: actual };
}

// ------------------------------------------------------ the Java agent

const MAVEN_CENTRAL = "https://repo1.maven.org/maven2";

export function javaAgentUrl(version: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`java_agent.version must be a release such as 2.34.0, got "${version}"`);
  return `${MAVEN_CENTRAL}/io/opentelemetry/javaagent/opentelemetry-javaagent/${version}/opentelemetry-javaagent-${version}.jar`;
}

async function ensureJavaAgent(version: string, cacheDir: string): Promise<{ jar: string; sha256: string }> {
  const url = javaAgentUrl(version);
  const dir = join(cacheDir, `opentelemetry-javaagent-${version}`);
  const jar = join(dir, "opentelemetry-javaagent.jar");
  const shaFile = join(dir, "opentelemetry-javaagent.jar.sha256");
  if (existsSync(jar) && existsSync(shaFile)) return { jar, sha256: readFileSync(shaFile, "utf-8").trim() };

  mkdirSync(dir, { recursive: true });
  const shaRes = await fetch(`${url}.sha256`);
  if (!shaRes.ok) throw new Error(`cannot download the Java agent ${version} checksum: HTTP ${shaRes.status}`);
  const expected = (await shaRes.text()).trim().split(/\s+/)[0].toLowerCase();
  const jarRes = await fetch(url);
  if (!jarRes.ok) throw new Error(`cannot download the Java agent ${version}: HTTP ${jarRes.status}`);
  const bytes = Buffer.from(await jarRes.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) throw new Error(`Java agent ${version}: SHA-256 mismatch (expected ${expected}, got ${actual})`);
  writeFileSync(jar, bytes);
  writeFileSync(shaFile, `${actual}\n`);
  return { jar, sha256: actual };
}

// JAVA_TOOL_OPTIONS reaches every JVM the command starts, whatever form the
// command has (java -jar, a start script, mvn spring-boot:run).
export function javaToolOptions(agentJar: string, extensions: string[], existing?: string): string {
  const parts = [existing?.trim(), `-javaagent:${agentJar}`];
  if (extensions.length > 0) parts.push(`-Dotel.javaagent.extensions=${extensions.join(",")}`);
  return parts.filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ helpers

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => res(port));
    });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(
  check: () => Promise<boolean>,
  timeoutMs: number,
  what: string,
  gone?: () => string | undefined, // a reason to stop waiting at once
): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    const reason = gone?.();
    if (reason) throw new Error(`${what} is not available: ${reason}`);
    await sleep(250);
  }
  throw new Error(`timed out after ${timeoutMs / 1000}s waiting for ${what}`);
}

async function stop(proc: ReturnType<typeof Bun.spawn>, ms: number): Promise<void> {
  if (proc.exitCode !== null) return;
  proc.kill("SIGTERM"); // lets the SDK and the collector flush
  const done = await Promise.race([proc.exited.then(() => true), sleep(ms).then(() => false)]);
  if (!done) proc.kill("SIGKILL");
}

// The service runs as `sh -c <command>` in a process group of its own, and
// is stopped by signalling the whole group. Signalling only `sh` is not
// enough: some shells (dash, the Linux /bin/sh) keep running as the parent,
// so the signal stops `sh` and the service keeps running.
export function startService(command: string, cwd: string, env: NodeJS.ProcessEnv, logFile: string): ChildProcess {
  const log = openSync(logFile, "a");
  try {
    return spawn("sh", ["-c", command], { cwd, env, detached: true, stdio: ["ignore", log, log] });
  } finally {
    closeSync(log);
  }
}

export async function stopService(proc: ChildProcess, ms: number): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null || !proc.pid) return;
  const exited = new Promise<boolean>((res) => proc.once("exit", () => res(true)));
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-proc.pid!, sig); // the whole group
    } catch {
      // the group is gone
    }
  };
  signal("SIGTERM"); // lets the SDK flush
  const done = await Promise.race([exited, sleep(ms).then(() => false)]);
  if (!done) signal("SIGKILL");
  await sleep(200);
}

// ------------------------------------------------------- journey chaining

export function pick(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function fill(value: unknown, vars: Record<string, string>): unknown {
  if (typeof value === "string") {
    return value.replace(/\{\{(\w+)\}\}/g, (m, name) => {
      if (!(name in vars)) throw new Error(`{{${name}}} is not captured by an earlier journey`);
      return vars[name];
    });
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  }
  return value;
}

// --------------------------------------------------------------------- main

interface Flags {
  plan?: string;
  out?: string;
  version: string;
  cacheDir: string;
}

function parseFlags(argv: string[]): Flags {
  const f: Flags = { version: PINNED_COLLECTOR_VERSION, cacheDir: join(homedir(), ".cache", "aidlc-otel-observability") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--plan") f.plan = argv[++i];
    else if (a === "--out") f.out = argv[++i];
    else if (a === "--collector-version") f.version = argv[++i];
    else if (a === "--cache-dir") f.cacheDir = argv[++i];
  }
  return f;
}

export async function main(argv: string[]): Promise<number> {
  const flags = parseFlags(argv);
  if (!flags.plan || !flags.out) {
    process.stderr.write("usage: otel-observability-verify.ts --plan <verify-plan.json> --out <evidence.json>\n");
    return 2;
  }
  const planPath = resolve(flags.plan);
  const plan = JSON.parse(readFileSync(planPath, "utf-8")) as VerifyPlan;
  const outPath = resolve(flags.out);
  const workDir = join(dirname(outPath), "otel-observability-verify-run");
  mkdirSync(workDir, { recursive: true });
  const capturedFile = join(workDir, "captured.jsonl");
  writeFileSync(capturedFile, "");

  const started_at = new Date().toISOString();
  const collector = await ensureCollector(flags.version, flags.cacheDir);
  const port = await freePort();
  const configFile = join(workDir, "collector.yaml");
  writeFileSync(configFile, collectorConfig(port, capturedFile));

  const col = Bun.spawn([collector.bin, "--config", configFile], {
    stdout: Bun.file(join(workDir, "collector.log")),
    stderr: Bun.file(join(workDir, "collector.log")),
  });
  let svc: ChildProcess | undefined;
  let javaAgent: Evidence["java_agent"];
  const statuses: Record<string, number> = {};
  let atStartText: string | undefined;
  try {
    // The OTLP/HTTP receiver answers 405 to a GET: any answer means it is up.
    await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/v1/traces`)).status > 0, 20_000, "the fixture collector");

    const cwd = plan.start.cwd ? resolve(dirname(planPath), plan.start.cwd) : dirname(planPath);
    const agentEnv: Record<string, string> = {};
    if (plan.start.java_agent) {
      if (/-javaagent:/.test(plan.start.command)) {
        throw new Error("start.command carries its own -javaagent: remove it, start.java_agent attaches the agent");
      }
      const extensions = (plan.start.java_agent.extensions ?? []).map((e) => resolve(cwd, e));
      for (const e of extensions) {
        if (!existsSync(e)) throw new Error(`agent extension ${e} does not exist: build it first`);
      }
      const got = await ensureJavaAgent(plan.start.java_agent.version, flags.cacheDir);
      javaAgent = { version: plan.start.java_agent.version, sha256: got.sha256, extensions };
      agentEnv.JAVA_TOOL_OPTIONS = javaToolOptions(got.jar, extensions, plan.start.env?.JAVA_TOOL_OPTIONS ?? process.env.JAVA_TOOL_OPTIONS);
    }
    const base = plan.start.base_url.replace(/\/$/, "");
    // Another process on the service's address would answer in its place.
    const taken = await fetch(base + plan.start.ready_path).then(
      () => true,
      () => false,
    );
    if (taken) throw new Error(`something already answers at ${base}: stop it, then run the verification again`);
    svc = startService(
      plan.start.command,
      cwd,
      {
        ...process.env,
        ...plan.start.env,
        ...agentEnv,
        // The Telemetry Interface: standard variables only.
        OTEL_SDK_DISABLED: "false",
        OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`,
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
        OTEL_TRACES_EXPORTER: "otlp",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        // Export quickly, so a short run captures everything.
        OTEL_METRIC_EXPORT_INTERVAL: "1000",
        OTEL_BSP_SCHEDULE_DELAY: "200",
        OTEL_BLRP_SCHEDULE_DELAY: "200",
      },
      join(workDir, "service.log"),
    );
    await waitFor(
      async () => (await fetch(base + plan.start.ready_path)).ok,
      (plan.start.ready_timeout_seconds ?? 60) * 1000,
      `the service at ${base}${plan.start.ready_path}`,
      () =>
        svc && svc.exitCode !== null
          ? `it exited with code ${svc.exitCode} before it was ready; see ${join(workDir, "service.log")}`
          : undefined,
    );

    // Read what the service exports before the first journey, so the series
    // check sees the values recorded at startup and nothing a journey added.
    if (plan.series?.length) {
      const wanted = [...new Set(plan.series.map((sr) => sr.metric))];
      const startedWaiting = Date.now();
      // Only complete lines: the collector may not have written the newline
      // of its last export yet.
      const complete = () => {
        const t = existsSync(capturedFile) ? readFileSync(capturedFile, "utf-8") : "";
        return t.slice(0, t.lastIndexOf("\n") + 1);
      };
      atStartText = complete();
      while (Date.now() - startedWaiting < 10_000) {
        const now = parseCaptured(atStartText);
        if (wanted.every((m) => now.metricNames.has(m))) break;
        await sleep(250);
        atStartText = complete();
      }
      writeFileSync(join(workDir, "at-start.jsonl"), atStartText);
    }

    const vars: Record<string, string> = {};
    for (const j of plan.journeys) {
      const headers: Record<string, string> = { ...(j.request.headers ?? {}) };
      let body: string | undefined;
      if (j.request.body !== undefined) {
        const filled = fill(j.request.body, vars);
        body = typeof filled === "string" ? filled : JSON.stringify(filled);
        headers["Content-Type"] ??= "application/json";
      }
      const path = fill(j.request.path, vars) as string;
      const res = await fetch(base + path, { method: j.request.method, headers, body });
      statuses[j.id] = res.status;
      const text = await res.text();
      if (j.capture) {
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          throw new Error(`${j.id}: capture needs a JSON response, got: ${text.slice(0, 80)}`);
        }
        for (const [name, path] of Object.entries(j.capture)) {
          const v = pick(json, path);
          if (v === undefined || v === null) throw new Error(`${j.id}: response has no "${path}" to capture as ${name}`);
          vars[name] = String(v);
        }
      }
    }
    await sleep(2500); // at least two metric export intervals
  } finally {
    if (svc) await stopService(svc, 20_000);
    await sleep(500);
    await stop(col, 10_000);
  }

  const cap = parseCaptured(readFileSync(capturedFile, "utf-8"));
  const checks = evaluate(plan, cap, statuses, atStartText === undefined ? undefined : parseCaptured(atStartText));
  const failed = checks.filter((c) => c.required && !c.pass);
  const evidence: Evidence = {
    version: 1,
    plugin_version: PLUGIN_VERSION,
    collector: { distribution: "otelcol", version: flags.version, sha256: collector.sha256 },
    ...(javaAgent ? { java_agent: javaAgent } : {}),
    started_at,
    pass: failed.length === 0,
    findings_count: failed.length,
    checks,
    counts: { spans: cap.spans.length, metrics: cap.metricNames.size, log_records: cap.logs.length },
  };
  writeFileSync(outPath, `${JSON.stringify(evidence, null, 2)}\n`);

  for (const c of checks) process.stdout.write(`${c.pass ? "PASS" : c.required ? "FAIL" : "NOTE"}  ${c.id}: ${c.detail}\n`);
  process.stdout.write(`\n${evidence.pass ? "PASS" : "FAIL"}: ${failed.length} required check(s) failed. Evidence: ${outPath}\n`);
  return 0;
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`otel-observability-verify: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    },
  );
}

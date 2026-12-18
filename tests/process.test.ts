// The verify tool must stop the whole service, not only the shell that
// started it. With `sleep 30; true`, every shell (bash and dash) stays as the
// parent of `sleep`, as dash does with a Java service. Before 0.2.8 the tool
// signalled only the shell, and on Linux the service kept running.

import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startService, stopService } from "../tools/otel-observability-verify.ts";

function alive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

test("stopping the service stops every process the shell started", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "otel-observability-process-")), "service.log");
  const svc = startService("sleep 30; true", tmpdir(), process.env, log);
  await new Promise((r) => setTimeout(r, 300));
  expect(alive(svc.pid!)).toBe(true);
  await stopService(svc, 5_000);
  expect(alive(svc.pid!)).toBe(false);
});

// 0.2.17: a launcher (for example mvn) can exit while the JVM it forked keeps
// running. The tool must wait for the whole group, and kill what stays.
test("stopping the service waits for a process the launcher left behind", async () => {
  const log = join(mkdtempSync(join(tmpdir(), "otel-observability-process-")), "service.log");
  const svc = startService("(trap '' TERM; sleep 30) & exit 0", tmpdir(), process.env, log);
  await new Promise((r) => setTimeout(r, 300));
  expect(alive(svc.pid!)).toBe(true); // the child is still in the group
  await stopService(svc, 1_000);
  expect(alive(svc.pid!)).toBe(false);
}, 15_000);

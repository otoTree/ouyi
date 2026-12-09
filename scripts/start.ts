import { resolve } from "node:path";
import { loadEnvironment, root } from "./environment";
import { getEnv } from "../src/lib/env";

loadEnvironment();
const env = getEnv();
// Production manages infrastructure separately; application startup still initializes it.
const { initialize } = await import("../src/server/initialize");
await initialize();
// Only Web and the worker need persistent connections after initialization.
const { getSql } = await import("../src/db/connection");
await getSql().end({ timeout: 5 });
const child = Bun.spawn(
  [
    "node",
    resolve(root, "node_modules/next/dist/bin/next"),
    "start",
    "--hostname",
    env.APP_HOST,
    "--port",
    String(env.APP_PORT),
  ],
  { stdout: "inherit", stderr: "inherit", env: process.env },
);
const worker = Bun.spawn(["bun", resolve(root, "scripts/worker.ts")], {
  stdout: "inherit",
  stderr: "inherit",
  env: process.env,
});
let stopping = false;
function stop(signal: "SIGINT" | "SIGTERM" = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  child.kill(signal);
  worker.kill(signal);
  // Leave time for Next.js requests and worker database operations to finish.
  const timer = setTimeout(() => {
    child.kill("SIGKILL");
    worker.kill("SIGKILL");
  }, 30000);
  timer.unref();
}
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => stop(signal));
const first = await Promise.race([
  child.exited.then((code) => ({ name: "Web", code })),
  worker.exited.then((code) => ({ name: "提醒进程", code })),
]);
const expected = stopping;
if (!expected) console.error(`[启动] ${first.name} 已退出，停止整个应用。`);
stop();
await Promise.all([child.exited, worker.exited]);
// An unexpected worker exit must restart the whole container as well.
process.exitCode = expected ? 0 : first.code || 1;

import { createServer } from "node:net";
import { resolve as resolvePath } from "node:path";
import { loadEnvironment, root } from "./environment";
import { getEnv } from "../src/lib/env";
import { compose } from "./infra";

loadEnvironment(true);
const env = getEnv();
await new Promise<void>((resolve, reject) => {
  const server = createServer();
  server.once("error", () =>
    reject(
      new Error(
        `应用端口 ${env.APP_PORT} 已占用，请修改 .env 中的 APP_PORT。本次不会启动第二个应用。`,
      ),
    ),
  );
  server.listen(env.APP_PORT, env.APP_HOST, () =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

console.log("[1/3] 启动本项目 PostgreSQL 和 MinIO，等待健康检查…");
await compose("up");
console.log("[2/3] 执行增量迁移并初始化私有存储…");
const { initialize } = await import("../src/server/initialize");
await initialize();
console.log(`[3/3] 启动工作台：http://${env.APP_HOST}:${env.APP_PORT}`);
const child = Bun.spawn(
  [
    "node",
    resolvePath(root, "node_modules/next/dist/bin/next"),
    "dev",
    "--hostname",
    env.APP_HOST,
    "--port",
    String(env.APP_PORT),
  ],
  { stdout: "inherit", stderr: "inherit", env: process.env },
);
const worker = Bun.spawn(["bun", resolvePath(root, "scripts/worker.ts")], {
  stdout: "inherit",
  stderr: "inherit",
  env: process.env,
});
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
    worker.kill(signal);
    console.log(
      "\n应用已停止。数据库和存储继续保留；运行 bun infra:down 停止本项目服务。",
    );
  });
}
process.exitCode = await child.exited;
worker.kill("SIGTERM");
await worker.exited;

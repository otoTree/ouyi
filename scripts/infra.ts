import { resolve } from "node:path";
import { loadEnvironment, root } from "./environment";
import { getEnv } from "../src/lib/env";

export async function compose(action: "up" | "down" | "logs") {
  loadEnvironment(action === "up");
  const env = getEnv();
  const args =
    action === "up"
      ? ["up", "-d", "--wait", "--wait-timeout", "120"]
      : action === "logs"
        ? ["logs", "--tail", "100", "-f"]
        : ["down", "--remove-orphans"];
  const child = Bun.spawn(
    [
      "docker",
      "compose",
      "--project-name",
      env.COMPOSE_PROJECT_NAME,
      "--env-file",
      resolve(root, ".env"),
      "--file",
      resolve(root, "compose.yaml"),
      ...args,
    ],
    {
      cwd: root,
      env: process.env,
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  if ((await child.exited) !== 0)
    throw new Error(
      "本项目 Docker 服务操作失败，请检查 Docker Desktop、端口占用和上方日志。",
    );
}

if (import.meta.main) {
  const action = process.argv[2];
  if (action !== "up" && action !== "down" && action !== "logs")
    throw new Error("用法：bun scripts/infra.ts up|down|logs");
  await compose(action);
}

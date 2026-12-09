import {
  existsSync,
  mkdirSync,
  writeFileSync,
  appendFileSync,
  readFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { config } from "dotenv";

export const root = fileURLToPath(new URL("../", import.meta.url));

export function loadEnvironment(create = false) {
  process.chdir(root);
  const path = resolve(root, ".env");
  if (!existsSync(path) && create) {
    if (process.env.NODE_ENV === "production")
      throw new Error("生产环境必须显式配置环境变量，不能自动生成开发配置");
    const secret = () => randomBytes(24).toString("hex");
    writeFileSync(
      path,
      `# 由 bun dev 自动生成，请勿提交\nCOMPOSE_PROJECT_NAME=ouyi-deployportal\nAPP_HOST=127.0.0.1\nAPP_PORT=3510\nPG_HOST=127.0.0.1\nPG_PORT=35432\nPG_DATABASE=ouyi_workspace\nPG_USER=ouyi\nPG_PASSWORD=${secret()}\nMINIO_PORT=39000\nMINIO_CONSOLE_PORT=39001\nMINIO_ROOT_USER=ouyi_local\nMINIO_ROOT_PASSWORD=${secret()}\nS3_ENDPOINT=http://127.0.0.1:39000\nS3_REGION=us-east-1\nS3_BUCKET=ouyi-private\n`,
      { mode: 0o600, flag: "wx" },
    );
    console.log("已生成 .env，使用本项目独立的随机密码。");
  }
  config({ path: [resolve(root, ".env.local"), path], quiet: true });
  if (create && process.env.NODE_ENV !== "production") {
    const current = readFileSync(path, "utf8");
    const additions: string[] = [];
    for (const [key, value] of Object.entries({
      ADMIN_EMAIL: "chenqiyao1024@163.com",
      ADMIN_NAME: "管理员",
      ADMIN_PASSWORD: randomBytes(18).toString("base64url"),
      NOTIFICATION_SECRET: randomBytes(32).toString("hex"),
      SESSION_SECURE: "false",
    })) {
      if (!process.env[key] && !new RegExp(`^${key}=`, "m").test(current)) {
        additions.push(`${key}=${value}`);
        process.env[key] = value;
      }
    }
    if (additions.length) {
      appendFileSync(
        path,
        "\n# 本地登录及通知加密配置\n" + additions.join("\n") + "\n",
      );
      console.log("已补充本地管理员配置；账号密码请查看 .env。");
    }
  }
  mkdirSync(resolve(root, ".runtime"), { recursive: true });
}

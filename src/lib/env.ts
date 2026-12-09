import { z } from "zod";

const port = z.coerce.number().int().min(1024).max(65535);
const optionalText = (value: unknown) => (value === "" ? undefined : value);
const flag = (fallback: boolean) =>
  z
    .enum(["true", "false"])
    .default(String(fallback) as "true" | "false")
    .transform((v) => v === "true");
const schema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    COMPOSE_PROJECT_NAME: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]*$/)
      .default("ouyi-deployportal"),
    APP_HOST: z.string().default("127.0.0.1"),
    APP_PORT: port.default(3510),
    PG_HOST: z.string().default("127.0.0.1"),
    PG_PORT: port.default(35432),
    PG_DATABASE: z.string().min(1).default("ouyi_workspace"),
    PG_USER: z.string().min(1).default("ouyi"),
    PG_PASSWORD: z.preprocess(optionalText, z.string().min(16).optional()),
    DATABASE_URL: z
      .union([z.url().refine((v) => /^postgres(ql)?:/.test(v)), z.literal("")])
      .optional(),
    MINIO_PORT: port.default(39000),
    MINIO_CONSOLE_PORT: port.default(39001),
    MINIO_ROOT_USER: z.preprocess(optionalText, z.string().min(3).optional()),
    MINIO_ROOT_PASSWORD: z.preprocess(
      optionalText,
      z.string().min(16).optional(),
    ),
    S3_ENDPOINT: z
      .url()
      .refine(
        (v) => /^https?:\/\//.test(v),
        "S3_ENDPOINT 必须为 HTTP 或 HTTPS 地址",
      ),
    S3_REGION: z.string().default("us-east-1"),
    S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: flag(true),
    S3_AUTO_CREATE_BUCKET: flag(true),
    ADMIN_EMAIL: z
      .email()
      .transform((v) => v.toLowerCase())
      .optional(),
    ADMIN_NAME: z.string().min(1).default("管理员"),
    ADMIN_PASSWORD: z.string().min(12).max(200).optional(),
    NOTIFICATION_SECRET: z.string().min(32).optional(),
    SESSION_SECURE: z.enum(["true", "false"]).optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.DATABASE_URL && !v.PG_PASSWORD)
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "请配置 PostgreSQL 连接字符串，或填写本地 PG_PASSWORD",
      });
    if (Boolean(v.ADMIN_EMAIL) !== Boolean(v.ADMIN_PASSWORD))
      ctx.addIssue({
        code: "custom",
        message: "ADMIN_EMAIL 与 ADMIN_PASSWORD 必须成对配置",
      });
    if (
      new Set([
        v.APP_PORT,
        ...(!v.DATABASE_URL ? [v.PG_PORT] : []),
        ...(!v.S3_ACCESS_KEY_ID ? [v.MINIO_PORT, v.MINIO_CONSOLE_PORT] : []),
      ]).size !==
      1 + (!v.DATABASE_URL ? 1 : 0) + (!v.S3_ACCESS_KEY_ID ? 2 : 0)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "应用、PostgreSQL、MinIO 的端口必须互不相同",
      });
    }
    if (Boolean(v.S3_ACCESS_KEY_ID) !== Boolean(v.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({ code: "custom", message: "S3 访问密钥必须成对设置" });
    }
    if (!v.S3_ACCESS_KEY_ID && !(v.MINIO_ROOT_USER && v.MINIO_ROOT_PASSWORD))
      ctx.addIssue({
        code: "custom",
        path: ["S3_ACCESS_KEY_ID"],
        message:
          "请配置 S3_ACCESS_KEY_ID 与 S3_SECRET_ACCESS_KEY，或完整的本地 MinIO 凭据",
      });
  });

export function parseEnv(input: Record<string, string | undefined>) {
  const result = schema.safeParse(input);
  if (!result.success) {
    // Do not include values: these may contain database or storage credentials.
    throw new Error(
      "环境配置不正确：" +
        result.error.issues
          .map((i) => `${i.path.join(".") || "ports"}: ${i.message}`)
          .join("；"),
    );
  }
  const v = result.data;
  const databaseUrl =
    v.DATABASE_URL ||
    `postgresql://${encodeURIComponent(v.PG_USER)}:${encodeURIComponent(v.PG_PASSWORD!)}@${v.PG_HOST}:${v.PG_PORT}/${encodeURIComponent(v.PG_DATABASE)}`;
  return {
    ...v,
    databaseUrl,
    s3AccessKey: v.S3_ACCESS_KEY_ID || v.MINIO_ROOT_USER!,
    s3SecretKey: v.S3_SECRET_ACCESS_KEY || v.MINIO_ROOT_PASSWORD!,
  };
}

export const getEnv = () => parseEnv(process.env);

import { describe, expect, test } from "bun:test";
import { parseEnv } from "../../src/lib/env";
import { companySchema as companyInput } from "../../src/features/shared/validation";
import { isOpen as isOpenProject } from "../../src/features/shared/catalog";

const fixture = {
  PG_PASSWORD: "a-password-at-least-16-chars",
  MINIO_ROOT_USER: "ouyi_test",
  MINIO_ROOT_PASSWORD: "another-password-at-least-16-chars",
  S3_ENDPOINT: "http://127.0.0.1:39000",
  S3_BUCKET: "ouyi-test",
};
const external = {
  NODE_ENV: "production",
  DATABASE_URL:
    "postgresql://app:url-encoded-password@db.example.com:5432/workspace?sslmode=require",
  S3_ENDPOINT: "https://objects.example.com",
  S3_BUCKET: "ouyi-private",
  S3_ACCESS_KEY_ID: "external-access-key",
  S3_SECRET_ACCESS_KEY: "external-secret-key",
};

describe("环境校验", () => {
  test("拒绝应用、数据库和存储端口冲突", () => {
    expect(() => parseEnv({ ...fixture, APP_PORT: "35432" })).toThrow(
      "端口必须互不相同",
    );
  });
  test("连接串正确编码特殊字符密码", () => {
    const password = "a@b:/c#d?e%f-long-password";
    const env = parseEnv({ ...fixture, PG_PASSWORD: password });
    expect(decodeURIComponent(new URL(env.databaseUrl).password)).toBe(
      password,
    );
  });
  test("错误信息不泄露密码", () => {
    expect(() => parseEnv({ ...fixture, PG_PASSWORD: "secret" })).toThrow(
      "PG_PASSWORD",
    );
    try {
      parseEnv({ ...fixture, PG_PASSWORD: "secret" });
    } catch (error) {
      expect(String(error)).not.toContain("secret");
    }
  });
  test("S3 密钥必须成对配置", () => {
    expect(() =>
      parseEnv({ ...fixture, S3_ACCESS_KEY_ID: "only-one-key" }),
    ).toThrow("成对设置");
  });
  test("外部服务仅需 PostgreSQL URL 与标准 S3 凭据", () => {
    const env = parseEnv(external);
    expect(env.databaseUrl).toBe(external.DATABASE_URL);
    expect(env.s3AccessKey).toBe(external.S3_ACCESS_KEY_ID);
    expect(env.s3SecretKey).toBe(external.S3_SECRET_ACCESS_KEY);
    expect(env.PG_PASSWORD).toBeUndefined();
    expect(env.MINIO_ROOT_PASSWORD).toBeUndefined();
  });
  test("外部服务不受无关本地端口限制，S3 模式严格解析", () => {
    const env = parseEnv({
      ...external,
      APP_PORT: "35432",
      S3_FORCE_PATH_STYLE: "false",
      S3_AUTO_CREATE_BUCKET: "false",
    });
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
    expect(env.S3_AUTO_CREATE_BUCKET).toBe(false);
    expect(() => parseEnv({ ...external, S3_FORCE_PATH_STYLE: "yes" })).toThrow(
      "S3_FORCE_PATH_STYLE",
    );
  });
  test("缺少连接或 S3 凭据时给出对应错误", () => {
    expect(() => parseEnv({ ...external, DATABASE_URL: "" })).toThrow(
      "DATABASE_URL",
    );
    expect(() =>
      parseEnv({ ...external, S3_ACCESS_KEY_ID: "", S3_SECRET_ACCESS_KEY: "" }),
    ).toThrow("S3_ACCESS_KEY_ID");
    expect(() =>
      parseEnv({ ...external, DATABASE_URL: "https://db.example.com" }),
    ).toThrow("DATABASE_URL");
    expect(() =>
      parseEnv({ ...external, S3_ENDPOINT: "s3://ouyi-private" }),
    ).toThrow("S3_ENDPOINT");
  });
});

describe("业务边界", () => {
  test("暂缓和未开始的项目仍属未完成", () => {
    expect(isOpenProject("paused")).toBe(true);
    expect(isOpenProject("not_started")).toBe(true);
    expect(isOpenProject("completed")).toBe(false);
    expect(isOpenProject("ended")).toBe(false);
  });
  test("客户必须有有效名称和参与同事", () => {
    const company = {
      name: "示例团队",
      entityType: "team",
      track: "unclassified",
      serviceLevel: 0,
      participants: [{ name: "录入人", memberId: null }],
    };
    expect(companyInput.safeParse(company).success).toBe(true);
    expect(companyInput.safeParse({ ...company, name: "  " }).success).toBe(
      false,
    );
    expect(
      companyInput.safeParse({ ...company, participants: [] }).success,
    ).toBe(false);
    expect(
      companyInput.safeParse({ ...company, serviceLevel: -1 }).success,
    ).toBe(false);
  });
});

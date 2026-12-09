import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { loadEnvironment } from "../scripts/environment";
import { getEnv } from "../src/lib/env";
import { migrateDatabase } from "../src/db/migrate";
import { ensurePrivateBucket, createStorageClient } from "../src/lib/storage";

import { verifyDictionaryUpgrade } from "./dictionary-upgrade";

loadEnvironment();
const env = getEnv();
if (env.NODE_ENV === "production")
  throw new Error("集成验证仅用于本地开发环境");
const db = postgres(env.databaseUrl, { max: 1 });
const storage = createStorageClient();
const key = `integration-tests/${randomUUID()}.txt`;
try {
  await verifyDictionaryUpgrade();
  await Promise.all([migrateDatabase(), migrateDatabase()]);
  const [{ count: before }] =
    await db`select count(*)::int as count from drizzle.__drizzle_migrations`;
  await migrateDatabase();
  const [{ count: after }] =
    await db`select count(*)::int as count from drizzle.__drizzle_migrations`;
  assert.equal(before, after, "重复迁移不能添加重复记录");
  await ensurePrivateBucket();
  await ensurePrivateBucket();

  const rollback = new Error("rollback test fixtures");
  try {
    await db.begin(async (tx) => {
      const [member] =
        await tx`insert into members(email, name) values (${`test-${randomUUID()}@example.invalid`}, '集成验证') returning id, status, role`;
      assert.equal(member.status, "invited");
      assert.equal(member.role, "viewer");
      const [a] =
        await tx`insert into companies(name) values ('test a') returning id`;
      const [b] =
        await tx`insert into companies(name) values ('test b') returning id`;
      const [project] =
        await tx`insert into projects(company_id, name) values (${a.id}, 'test project') returning id`;
      await assert.rejects(
        tx.savepoint(async (s) => {
          await s`insert into contracts(company_id, project_id, name) values (${b.id}, ${project.id}, 'invalid association')`;
        }),
        /contracts_project_same_company_fk/,
      );
      await assert.rejects(
        tx.savepoint(async (s) => {
          await s`insert into contracts(company_id, name, amount, received) values (${a.id}, 'invalid money', 100, 101)`;
        }),
        /contracts_amounts_valid/,
      );
      await assert.rejects(
        tx.savepoint(async (s) => {
          await s`insert into attachments(company_id, kind, object_key, file_name, mime_type, size, uploaded_by) values (${a.id}, 'contract', 'test-invalid', 'test.txt', 'text/plain', 1, ${member.id})`;
        }),
        /attachments_target_valid/,
      );
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }

  const Body = "ouyi private storage integration check";
  await storage.send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      Body,
      ContentType: "text/plain",
    }),
  );
  const object = await storage.send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }),
  );
  assert.equal(await object.Body?.transformToString(), Body);
  const anonymous = await fetch(`${env.S3_ENDPOINT}/${env.S3_BUCKET}/${key}`);
  assert.equal(anonymous.status, 403, "私有附件不能匿名下载");
  console.log(
    "PASS: 并发及重复迁移、邀请默认权限、跨公司关联约束、金额校验、附件归属、MinIO 字节一致性及匿名访问拒绝。",
  );
} finally {
  await storage
    .send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
    .catch(() => {});
  storage.destroy();
  await db.end();
}

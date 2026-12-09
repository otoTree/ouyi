import { resolve } from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { getEnv } from "../lib/env";

export async function migrateDatabase() {
  // A dedicated single connection keeps the session lock throughout migration.
  const client = postgres(getEnv().databaseUrl, {
    max: 1,
    connect_timeout: 10,
    onnotice: () => {},
  });
  try {
    await client`select pg_advisory_lock(1869969769, 1)`;
    try {
      await migrate(drizzle(client), {
        migrationsFolder: resolve(process.cwd(), "drizzle"),
      });
      console.log("[init] PostgreSQL 增量迁移完成。");
    } finally {
      await client`select pg_advisory_unlock(1869969769, 1)`;
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}

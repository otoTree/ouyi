import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, and, ne, sql } from "drizzle-orm";
import { members, notificationSettings } from "../db/schema";
import { getEnv } from "../lib/env";

export async function bootstrapAdmin() {
  const env = getEnv();
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD)
    throw new Error("请先配置 ADMIN_EMAIL 和 ADMIN_PASSWORD");
  const client = postgres(env.databaseUrl, { max: 1 });
  try {
    await drizzle(client).transaction(async (db) => {
      await db.execute(sql`select pg_advisory_xact_lock(1869969769, 2)`);
      await db
        .update(members)
        .set({
          authSubject: null,
          status: "disabled",
          role: "viewer",
          updatedAt: new Date(),
          credentialVersion: sql`credential_version + 1`,
        })
        .where(
          and(
            eq(members.authSubject, "environment-admin"),
            ne(members.email, env.ADMIN_EMAIL!),
          ),
        );
      await db
        .insert(members)
        .values({
          email: env.ADMIN_EMAIL!,
          name: env.ADMIN_NAME,
          authSubject: "environment-admin",
          role: "admin",
          status: "active",
        })
        .onConflictDoUpdate({
          target: members.email,
          set: {
            name: env.ADMIN_NAME,
            authSubject: "environment-admin",
            role: "admin",
            status: "active",
            passwordHash: null,
            mustChangePassword: false,
          },
        });
      await db
        .insert(notificationSettings)
        .values({ id: 1 })
        .onConflictDoNothing();
    });
    console.log("[init] 环境变量管理员与站内提醒配置已就绪。");
  } finally {
    await client.end();
  }
}

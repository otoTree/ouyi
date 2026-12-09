import { randomBytes } from "node:crypto";
import { eq, and, sql } from "drizzle-orm";
import { getDb } from "../db/connection";
import { members, sessions, loginAttempts } from "../db/schema";
import { getEnv } from "../lib/env";
import {
  constantEquals,
  tokenHash,
  verifyPassword,
  rootFingerprint,
  hashPassword,
} from "./password";
import { AppError } from "./errors";
import { authenticated, audit } from "./context";
import { passwordSchema } from "../features/shared/validation";
import { z } from "zod";

export async function login(input: unknown) {
  const { email, password } = z
    .object({
      email: z
        .email()
        .max(254)
        .transform((v) => v.toLowerCase()),
      password: z.string().min(1).max(200),
    })
    .parse(input);
  const db = getDb();
  const key = tokenHash(email);
  const [limit] = await db
    .insert(loginAttempts)
    .values({ key, attempts: 1 })
    .onConflictDoUpdate({
      target: loginAttempts.key,
      set: {
        attempts: sql`case when ${loginAttempts.windowStartedAt} < now() - interval '15 minutes' then 1 else ${loginAttempts.attempts} + 1 end`,
        windowStartedAt: sql`case when ${loginAttempts.windowStartedAt} < now() - interval '15 minutes' then now() else ${loginAttempts.windowStartedAt} end`,
      },
    })
    .returning();
  if (limit.attempts > 10)
    throw new AppError(429, "尝试次数较多，请在 15 分钟后再试");
  const [candidate] = await db
    .select()
    .from(members)
    .where(eq(members.email, email));
  const env = getEnv();
  const isRoot =
    candidate?.authSubject === "environment-admin" && email === env.ADMIN_EMAIL;
  const valid = isRoot
    ? constantEquals(password, env.ADMIN_PASSWORD || "")
    : await verifyPassword(password, candidate?.passwordHash || null);
  if (!candidate || candidate.status !== "active" || !valid)
    throw new AppError(401, "账号或密码不正确，或账号未获授权");
  const token = randomBytes(32).toString("hex");
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(members)
      .where(eq(members.id, candidate.id))
      .for("share");
    if (
      !current ||
      current.status !== "active" ||
      current.credentialVersion !== candidate.credentialVersion
    )
      throw new AppError(401, "账号已变更，请重试");
    await tx.insert(sessions).values({
      memberId: current.id,
      tokenHash: tokenHash(token),
      credentialVersion: current.credentialVersion,
      rootFingerprint: isRoot ? rootFingerprint() : null,
      expiresAt: new Date(Date.now() + 8 * 3600000),
    });
    await tx.delete(loginAttempts).where(eq(loginAttempts.key, key));
    await audit(tx, current, "登录工作台", "session");
  });
  return { token, mustChangePassword: candidate.mustChangePassword };
}

export async function logout(token: string | undefined) {
  if (token)
    await getDb()
      .delete(sessions)
      .where(eq(sessions.tokenHash, tokenHash(token)));
}
export async function changePassword(
  token: string | undefined,
  input: unknown,
) {
  const value = z
    .object({ currentPassword: z.string().max(200), password: passwordSchema })
    .parse(input);
  return authenticated(
    token,
    async (db, member) => {
      if (member.authSubject === "environment-admin")
        throw new AppError(400, "首位管理员的密码请通过环境变量修改");
      if (!(await verifyPassword(value.currentPassword, member.passwordHash)))
        throw new AppError(400, "当前密码不正确");
      if (value.password === value.currentPassword)
        throw new AppError(400, "新密码不能与当前密码相同");
      const next = await hashPassword(value.password);
      await db
        .update(members)
        .set({
          passwordHash: next,
          mustChangePassword: false,
          credentialVersion: sql`credential_version + 1`,
          version: sql`version + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(members.id, member.id),
            eq(members.credentialVersion, member.credentialVersion),
          ),
        );
      await db.delete(sessions).where(eq(sessions.memberId, member.id));
      await audit(db, member, "修改登录密码", "member", member.id);
      return { ok: true };
    },
    true,
  );
}

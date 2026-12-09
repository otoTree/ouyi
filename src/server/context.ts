import { eq, and, gt } from "drizzle-orm";
import { getDb, type Executor, type Transaction } from "../db/connection";
import { members, sessions, projectGrants, auditLogs } from "../db/schema";
import { getEnv } from "../lib/env";
import { AppError } from "./errors";
import { tokenHash, rootFingerprint, constantEquals } from "./password";
export type Member = typeof members.$inferSelect;
export async function resolveMember(
  token: string | undefined,
  db: Executor = getDb(),
  lock = false,
) {
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    throw new AppError(401, "请先登录");
  const query = db
    .select({ member: members, session: sessions })
    .from(sessions)
    .innerJoin(members, eq(members.id, sessions.memberId))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash(token)),
        gt(sessions.expiresAt, new Date()),
        eq(members.status, "active"),
      ),
    );
  const [row] = await (lock
    ? query.for("share", { of: [members, sessions] })
    : query);
  if (!row || row.session.credentialVersion !== row.member.credentialVersion)
    throw new AppError(401, "登录已失效或账号已停用");
  if (
    row.member.authSubject === "environment-admin" &&
    (row.member.email !== getEnv().ADMIN_EMAIL ||
      !row.session.rootFingerprint ||
      !constantEquals(row.session.rootFingerprint, rootFingerprint()))
  )
    throw new AppError(401, "管理员配置已变更，请重新登录");
  return row.member;
}
export function requireAdmin(member: Member) {
  if (member.role !== "admin") throw new AppError(403, "此操作仅管理员可用");
}
export function requireEditor(member: Member) {
  if (member.role === "viewer") throw new AppError(403, "当前账号只有查看权限");
}
export async function projectAccess(
  db: Executor,
  member: Member,
  id: string,
  write = false,
) {
  if (write) requireEditor(member);
  if (member.role === "admin") return;
  const [grant] = await db
    .select()
    .from(projectGrants)
    .where(
      and(
        eq(projectGrants.memberId, member.id),
        eq(projectGrants.projectId, id),
      ),
    )
    .for("share");
  if (!grant) throw new AppError(404, "项目不存在或当前账号无权访问");
}
export async function authenticated<T>(
  token: string | undefined,
  action: (db: Transaction, member: Member) => Promise<T>,
  allowPasswordChange = false,
) {
  return getDb().transaction(async (db) => {
    const member = await resolveMember(token, db, true);
    if (member.mustChangePassword && !allowPasswordChange)
      throw new AppError(403, "首次登录请先修改初始密码");
    return action(db, member);
  });
}
export async function audit(
  db: Executor,
  member: Member | null,
  action: string,
  entityType: string,
  entityId?: string,
  metadata: Record<string, unknown> = {},
) {
  await db
    .insert(auditLogs)
    .values({ actorId: member?.id, action, entityType, entityId, metadata });
}

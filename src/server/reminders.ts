import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import nodemailer from "nodemailer";
import {
  getDb,
  type Executor,
  type Database,
  type Transaction,
} from "../db/connection";
import {
  notifications,
  notificationDeliveries,
  notificationSettings,
  companyParticipants,
  members,
  projectGrants,
} from "../db/schema";
import { authenticated, requireAdmin, type Member } from "./context";
import { visibleCompanies } from "./workspace";
import { loadDictionaries } from "./dictionaries";
import { decrypt } from "./password";
import { isOpen } from "../features/shared/catalog";
import { AppError } from "./errors";

async function recipientProjects(db: Executor, member: Member) {
  const participating = await db
    .select()
    .from(companyParticipants)
    .where(eq(companyParticipants.memberId, member.id));
  const companyIds = new Set(participating.map((p) => p.companyId));
  const all = await visibleCompanies(member, db);
  const dictionaries = await loadDictionaries(db);
  return all.flatMap((c) =>
    c.projects
      .filter(
        (p) =>
          isOpen(p.status, dictionaries) &&
          (companyIds.has(c.id) ||
            (p.ownerMemberId === member.id && p.ownerAvailable)),
      )
      .map((p) => ({ ...p, companyName: c.name })),
  );
}
export async function scheduleReminders(
  now = new Date(),
  database: Database | Transaction = getDb(),
) {
  return database.transaction(async (db) => {
    const [settings] = await db
      .select()
      .from(notificationSettings)
      .where(
        and(
          eq(notificationSettings.id, 1),
          eq(notificationSettings.enabled, true),
          lte(notificationSettings.nextRunAt, now),
        ),
      )
      .for("update", { skipLocked: true });
    if (!settings) return 0;
    const active = await db
      .select()
      .from(members)
      .where(eq(members.status, "active"));
    let count = 0;
    for (const member of active) {
      const projects = await recipientProjects(db, member);
      if (!projects.length) continue;
      const [notice] = await db
        .insert(notifications)
        .values({
          memberId: member.id,
          cycleAt: settings.nextRunAt,
          projectIds: projects.map((p) => p.id),
        })
        .onConflictDoNothing()
        .returning();
      if (!notice) continue;
      const channels = [
        "inapp",
        ...(settings.emailEnabled && member.emailNotifications
          ? ["email"]
          : []),
        ...(settings.webhookEnabled && member.webhookEncrypted
          ? ["webhook"]
          : []),
      ];
      await db.insert(notificationDeliveries).values(
        channels.map((channel) => ({
          notificationId: notice.id,
          channel,
          status: channel === "inapp" ? "sent" : "pending",
          sentAt: channel === "inapp" ? now : null,
        })),
      );
      count++;
    }
    // Missed cycles collapse into one reminder, avoiding a burst after downtime.
    await db
      .update(notificationSettings)
      .set({
        nextRunAt: new Date(now.getTime() + settings.intervalDays * 86400000),
        version: sql`version + 1`,
        updatedAt: now,
      })
      .where(eq(notificationSettings.id, 1));
    return count;
  });
}
export async function listReminders(token: string | undefined) {
  return authenticated(token, async (db, member) => {
    const current = await recipientProjects(db, member);
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.memberId, member.id))
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    return rows
      .map((n) => ({
        id: n.id,
        createdAt: n.createdAt,
        readAt: n.readAt,
        projects: current.filter((p) => n.projectIds.includes(p.id)),
      }))
      .filter((n) => n.projects.length);
  });
}
export async function readReminder(token: string | undefined, id: string) {
  return authenticated(token, async (db, member) => {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(eq(notifications.id, id), eq(notifications.memberId, member.id)),
      );
    return { ok: true };
  });
}
export async function reminderSettings(token: string | undefined) {
  return authenticated(token, async (db, member) => {
    requireAdmin(member);
    const [s] = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.id, 1));
    if (!s) throw new AppError(503, "提醒配置尚未初始化");
    const { smtpPasswordEncrypted, ...safe } = s;
    return { ...safe, hasSmtpPassword: Boolean(smtpPasswordEncrypted) };
  });
}
export async function deliveryHistory(token: string | undefined) {
  return authenticated(token, async (db, member) => {
    requireAdmin(member);
    return db
      .select({
        id: notificationDeliveries.id,
        channel: notificationDeliveries.channel,
        status: notificationDeliveries.status,
        attempts: notificationDeliveries.attempts,
        error: notificationDeliveries.error,
        sentAt: notificationDeliveries.sentAt,
        createdAt: notifications.createdAt,
        name: members.name,
      })
      .from(notificationDeliveries)
      .innerJoin(
        notifications,
        eq(notifications.id, notificationDeliveries.notificationId),
      )
      .innerJoin(members, eq(members.id, notifications.memberId))
      .orderBy(desc(notifications.createdAt))
      .limit(200);
  });
}
export async function deliverReminders() {
  // One worker at a time; row locks also make multiple app instances safe.
  for (let i = 0; i < 25; i++) {
    const processed = await getDb().transaction(async (db) => {
      const [d] = await db
        .select()
        .from(notificationDeliveries)
        .where(
          and(
            inArray(notificationDeliveries.status, ["pending", "retry"]),
            lte(notificationDeliveries.nextAttemptAt, new Date()),
          ),
        )
        .for("update", { skipLocked: true })
        .limit(1);
      if (!d) return false;
      const [n] = await db
        .select()
        .from(notifications)
        .where(eq(notifications.id, d.notificationId));
      const [member] = await db
        .select()
        .from(members)
        .where(eq(members.id, n.memberId))
        .for("share");
      const [s] = await db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.id, 1));
      if (member)
        await db
          .select()
          .from(projectGrants)
          .where(eq(projectGrants.memberId, member.id))
          .for("share");
      const current =
        member?.status === "active"
          ? (await recipientProjects(db, member)).filter((p) =>
              n.projectIds.includes(p.id),
            )
          : [];
      if (
        !s.enabled ||
        !current.length ||
        (d.channel === "email" &&
          (!s.emailEnabled || !member.emailNotifications)) ||
        (d.channel === "webhook" &&
          (!s.webhookEnabled || !member.webhookEncrypted))
      ) {
        await db
          .update(notificationDeliveries)
          .set({
            status: "cancelled",
            error: "账号、授权、参与关系或通知渠道已变更",
          })
          .where(eq(notificationDeliveries.id, d.id));
        return true;
      }
      try {
        if (d.channel === "email") {
          const smtp = nodemailer.createTransport({
            host: s.smtpHost,
            port: s.smtpPort,
            secure: s.smtpSecure,
            requireTLS: !s.smtpSecure,
            auth: { user: s.smtpUser, pass: decrypt(s.smtpPasswordEncrypted!) },
            connectionTimeout: 10000,
            socketTimeout: 15000,
          });
          try {
            await smtp.sendMail({
              from: s.smtpFrom,
              to: member.email,
              subject: "耦一咨询 · 请更新项目进展",
              messageId: `<${d.id}@ouyi-workspace.local>`,
              text: `${member.name}，请反馈以下项目的最新进展：\n\n${current.map((p) => `${p.companyName} / ${p.name}\n当前：${p.latestProgress || "待更新"}\n下一步：${p.nextAction || "待填写"}\n跟进日期：${p.nextFollowUp || "待安排"}`).join("\n\n")}\n\n请登录团队工作台更新。`,
            });
          } finally {
            smtp.close();
          }
        } else if (d.channel === "webhook") {
          // Group bots receive no customer/project information.
          const response = await fetch(decrypt(member.webhookEncrypted!), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              msgtype: "text",
              text: {
                content:
                  "耦一咨询工作台：有项目进展待更新，请相关同事登录工作台查看个人站内提醒。",
              },
            }),
            signal: AbortSignal.timeout(10000),
            redirect: "error",
          });
          const result = await response.json();
          if (!response.ok || result.errcode !== 0)
            throw new Error("delivery failed");
        }
        await db
          .update(notificationDeliveries)
          .set({
            status: "sent",
            sentAt: new Date(),
            attempts: d.attempts + 1,
            error: null,
          })
          .where(eq(notificationDeliveries.id, d.id));
      } catch {
        await db
          .update(notificationDeliveries)
          .set({
            status: d.attempts >= 4 ? "failed" : "retry",
            attempts: d.attempts + 1,
            error: "发送失败，请检查渠道配置与网络",
            nextAttemptAt: new Date(
              Date.now() + Math.pow(2, d.attempts) * 60000,
            ),
          })
          .where(eq(notificationDeliveries.id, d.id));
      }
      return true;
    });
    if (!processed) break;
  }
}

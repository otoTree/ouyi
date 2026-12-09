import { and, desc, eq, inArray, getTableColumns, sql } from "drizzle-orm";
import { type Executor, getDb } from "../db/connection";
import {
  companies,
  projects,
  contracts,
  companyParticipants,
  progressLogs,
  members,
  projectGrants,
  attachments,
} from "../db/schema";
import { type Member } from "./context";
import type {
  Company,
  WorkspaceData,
  MemberView,
} from "../features/shared/types";

import { loadDictionaries } from "./dictionaries";

export function memberView(member: Member, ids: string[] = []): MemberView {
  return {
    id: member.id,
    email: member.email,
    name: member.name,
    role: member.role,
    status: member.status,
    version: member.version,
    isRoot: member.authSubject === "environment-admin",
    mustChangePassword: member.mustChangePassword,
    emailNotifications: member.emailNotifications,
    hasWebhook: Boolean(member.webhookEncrypted),
    projectIds: ids,
  };
}
export async function visibleCompanies(
  member: Member,
  db: Executor = getDb(),
): Promise<Company[]> {
  const grants =
    member.role === "admin"
      ? []
      : await db
          .select({ id: projectGrants.projectId })
          .from(projectGrants)
          .where(eq(projectGrants.memberId, member.id))
          .for("share");
  if (member.role !== "admin" && !grants.length) return [];
  const projectRows = await db
    .select({
      ...getTableColumns(projects),
      ownerName: sql<string>`coalesce(${members.name}, ${projects.ownerName})`,
      ownerAvailable: sql<boolean>`coalesce(${members.status} = 'active' and
        (${members.role} = 'admin' or (${members.role} = 'editor' and exists
          (select 1 from project_grants g where g.member_id = ${projects.ownerMemberId} and g.project_id = ${projects.id}))), false)`,
    })
    .from(projects)
    .leftJoin(members, eq(members.id, projects.ownerMemberId))
    .where(
      member.role === "admin"
        ? undefined
        : inArray(
            projects.id,
            grants.map((g) => g.id),
          ),
    )
    .orderBy(desc(projects.updatedAt));
  const cids = [...new Set(projectRows.map((p) => p.companyId))];
  if (member.role !== "admin" && !cids.length) return [];
  const companyRows = await db
    .select()
    .from(companies)
    .where(member.role === "admin" ? undefined : inArray(companies.id, cids))
    .orderBy(desc(companies.updatedAt));
  if (!companyRows.length) return [];
  const ids = companyRows.map((c) => c.id),
    pids = projectRows.map((p) => p.id);
  const participantRows = await db
    .select()
    .from(companyParticipants)
    .where(inArray(companyParticipants.companyId, ids));
  const contractRows = await db
    .select()
    .from(contracts)
    .where(
      and(
        inArray(contracts.companyId, ids),
        member.role === "admin"
          ? undefined
          : inArray(contracts.projectId, pids),
      ),
    )
    .orderBy(desc(contracts.updatedAt));
  const logs = pids.length
    ? await db
        .select({
          id: progressLogs.id,
          projectId: progressLogs.projectId,
          authorName: members.name,
          content: progressLogs.content,
          statusId: progressLogs.statusId,
          statusName: progressLogs.statusName,
          recordKind: progressLogs.recordKind,
          contractChange: progressLogs.contractChange,
          nextAction: progressLogs.nextAction,
          nextFollowUp: progressLogs.nextFollowUp,
          createdAt: progressLogs.createdAt,
        })
        .from(progressLogs)
        .innerJoin(members, eq(members.id, progressLogs.authorId))
        .where(inArray(progressLogs.projectId, pids))
        .orderBy(desc(progressLogs.createdAt))
    : [];
  const logFiles = logs.length
    ? await db
        .select({
          id: attachments.id,
          fileName: attachments.fileName,
          mimeType: attachments.mimeType,
          size: attachments.size,
          progressLogId: attachments.progressLogId,
          projectId: attachments.projectId,
          contractId: attachments.contractId,
        })
        .from(attachments)
        .where(
          inArray(
            attachments.progressLogId,
            logs.map((l) => l.id),
          ),
        )
    : [];
  const visibleContractIds = new Set(contractRows.map((c) => c.id));
  const visibleProjectIds = new Set(pids);
  return JSON.parse(
    JSON.stringify(
      companyRows.map((c) => ({
        ...c,
        focus: member.role === "admin" ? c.focus : "",
        notes: member.role === "admin" ? c.notes : "",
        participants: participantRows
          .filter((p) => p.companyId === c.id)
          .map((p) => ({
            id: p.id,
            name: p.name,
            memberId: member.role === "admin" ? p.memberId : null,
          })),
        projects: projectRows.filter((p) => p.companyId === c.id),
        contracts: contractRows.filter((k) => k.companyId === c.id),
        logs: logs
          .filter((l) =>
            projectRows.some(
              (p) => p.companyId === c.id && p.id === l.projectId,
            ),
          )
          .map((l) => ({
            ...l,
            contractChange:
              l.contractChange &&
              visibleContractIds.has(l.contractChange.after.id)
                ? l.contractChange
                : null,
            attachments: logFiles
              .filter(
                (f) =>
                  f.progressLogId === l.id &&
                  (f.contractId
                    ? visibleContractIds.has(f.contractId)
                    : !!f.projectId && visibleProjectIds.has(f.projectId)),
              )
              .map(({ id, fileName, mimeType, size }) => ({
                id,
                fileName,
                mimeType,
                size,
              })),
          })),
      })),
    ),
  ) as Company[];
}
export async function workspace(
  member: Member,
  db: Executor = getDb(),
): Promise<WorkspaceData> {
  const ids =
    member.role === "admin"
      ? []
      : (
          await db
            .select()
            .from(projectGrants)
            .where(eq(projectGrants.memberId, member.id))
        ).map((g) => g.projectId);
  return {
    dictionaries: await loadDictionaries(db),
    me: memberView(member, ids),
    companies: await visibleCompanies(member, db),
    scope: member.role === "admin" ? "全部项目" : "本人获授权项目",
  };
}

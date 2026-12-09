import { and, eq, inArray, sql } from "drizzle-orm";
import {
  companies,
  companyParticipants,
  projects,
  progressLogs,
  contracts,
  members,
  projectGrants,
  sessions,
  notificationSettings,
  attachments,
} from "../db/schema";
import {
  authenticated,
  audit,
  requireAdmin,
  projectAccess,
  type Member,
} from "./context";
import type { Transaction } from "../db/connection";
import type {
  ContractSnapshot,
  ProgressContractChange,
} from "../features/shared/types";
import { AppError, conflict } from "./errors";
import {
  companySchema,
  versionSchema,
  projectSchema,
  classificationSchema,
  progressSchema,
  contractSchema,
  memberSchema,
  passwordSchema,
  settingsSchema,
  preferencesSchema,
} from "../features/shared/validation";
import { hashPassword, encrypt } from "./password";
import { loadDictionaries, requireDictionaryValue } from "./dictionaries";
import { memberView } from "./workspace";

export async function saveCompany(
  token: string | undefined,
  input: unknown,
  id?: string,
  classification = false,
) {
  return authenticated(token, async (db, member) => {
    requireAdmin(member);
    const dictionaries = await loadDictionaries(db, true);
    const [previous] = id
      ? await db.select().from(companies).where(eq(companies.id, id))
      : [];
    if (classification && id) {
      const d = classificationSchema.parse(input);
      requireDictionaryValue(dictionaries, "tracks", d.track, previous?.track);
      requireDictionaryValue(
        dictionaries,
        "levels",
        d.serviceLevel,
        previous?.serviceLevel,
      );
      const [updated] = await db
        .update(companies)
        .set({
          track: d.track,
          serviceLevel: d.serviceLevel,
          version: sql`version + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(companies.id, id), eq(companies.version, d.version)))
        .returning();
      if (!updated) throw conflict();
      await audit(db, member, "修改客户赛道与等级", "company", id);
      return updated;
    }
    const d = companySchema.parse(input),
      { participants, ...fields } = d;
    requireDictionaryValue(dictionaries, "tracks", d.track, previous?.track);
    requireDictionaryValue(
      dictionaries,
      "levels",
      d.serviceLevel,
      previous?.serviceLevel,
    );
    const unique = [
      ...new Map(
        participants.map((p) => [
          p.memberId ? `member:${p.memberId}` : `name:${p.name}`,
          p,
        ]),
      ).values(),
    ];
    const mids = unique.flatMap((p) => (p.memberId ? [p.memberId] : []));
    if (
      mids.length &&
      (
        await db
          .select()
          .from(members)
          .where(inArray(members.id, [...new Set(mids)]))
      ).length !== new Set(mids).size
    )
      throw new AppError(400, "参与成员不存在，请重新选择");
    let result;
    if (id) {
      const { version } = versionSchema.parse(input);
      [result] = await db
        .update(companies)
        .set({ ...fields, version: sql`version + 1`, updatedAt: new Date() })
        .where(and(eq(companies.id, id), eq(companies.version, version)))
        .returning();
      if (!result) throw conflict();
    } else [result] = await db.insert(companies).values(fields).returning();
    await db
      .delete(companyParticipants)
      .where(eq(companyParticipants.companyId, result.id));
    await db
      .insert(companyParticipants)
      .values(unique.map((p) => ({ ...p, companyId: result.id })));
    await audit(
      db,
      member,
      id ? "编辑客户档案" : "新建客户档案",
      "company",
      result.id,
    );
    return result;
  });
}

export async function saveProject(
  token: string | undefined,
  input: unknown,
  id?: string,
) {
  return authenticated(token, async (db, member) => {
    const d = projectSchema.parse(input);
    if (!id) requireAdmin(member);
    else await projectAccess(db, member, id, true);
    const dictionaries = await loadDictionaries(db, true);
    const [previous] = id
      ? await db.select().from(projects).where(eq(projects.id, id))
      : [];
    if (id && !previous) throw new AppError(404, "项目不存在");
    if (previous && previous.companyId !== d.companyId)
      throw new AppError(400, "项目不可更换所属公司");
    const ownerMemberId =
      d.ownerMemberId === undefined ? previous?.ownerMemberId : d.ownerMemberId;
    if (member.role !== "admin" && ownerMemberId !== previous?.ownerMemberId)
      throw new AppError(403, "仅管理员可以调整项目跟进人");
    let ownerName = previous?.ownerName || "";
    if (member.role === "admin") {
      if (!ownerMemberId)
        throw new AppError(400, "请选择跟进成员，旧姓名需由管理员确认关联");
      const [owner] = await db
        .select()
        .from(members)
        .where(eq(members.id, ownerMemberId))
        .for("share");
      if (
        !owner ||
        owner.status !== "active" ||
        !["admin", "editor"].includes(owner.role)
      )
        throw new AppError(
          400,
          "跟进人须为启用的管理员或项目负责人，请重新选择",
        );
      ownerName = owner.name;
    }
    const policySubcategoryId =
      d.category === "policy"
        ? d.policySubcategoryId === undefined
          ? previous?.policySubcategoryId || null
          : d.policySubcategoryId
        : null;
    if (policySubcategoryId)
      requireDictionaryValue(
        dictionaries,
        "policySubcategories",
        policySubcategoryId,
        previous?.policySubcategoryId || undefined,
      );
    const fields = {
      ...d,
      description: d.description ?? previous?.description ?? "",
      policySubcategoryId,
      ownerMemberId,
      ownerName,
    };
    requireDictionaryValue(
      dictionaries,
      "categories",
      d.category,
      previous?.category,
    );
    requireDictionaryValue(
      dictionaries,
      "statuses",
      d.status,
      previous?.status,
    );
    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, d.companyId));
    if (!company) throw new AppError(404, "客户不存在");
    let result;
    if (id) {
      const { version } = versionSchema.parse(input);
      const [old] = await db.select().from(projects).where(eq(projects.id, id));
      if (!old || old.companyId !== d.companyId)
        throw new AppError(400, "项目不可更换所属公司");
      const progressChanged =
        old.latestProgress !== d.latestProgress ||
        old.nextAction !== d.nextAction ||
        old.status !== d.status ||
        old.nextFollowUp !== d.nextFollowUp;
      [result] = await db
        .update(projects)
        .set({
          ...fields,
          version: sql`version + 1`,
          updatedAt: new Date(),
          ...(progressChanged ? { progressUpdatedAt: new Date() } : {}),
        })
        .where(and(eq(projects.id, id), eq(projects.version, version)))
        .returning();
      if (!result) throw conflict();
      if (progressChanged)
        await db.insert(progressLogs).values({
          projectId: id,
          authorId: member.id,
          content:
            d.latestProgress ||
            `项目状态调整为 ${dictionaries.statuses.find((v) => v.id === d.status)!.name}`,
          statusId: d.status,
          statusName: dictionaries.statuses.find((v) => v.id === d.status)!
            .name,
          nextAction: d.nextAction,
          nextFollowUp: d.nextFollowUp,
        });
    } else {
      [result] = await db
        .insert(projects)
        .values({ ...fields, progressUpdatedAt: new Date() })
        .returning();
      await db.insert(progressLogs).values({
        projectId: result.id,
        authorId: member.id,
        content: d.latestProgress || "项目已建立",
        statusId: d.status,
        statusName: dictionaries.statuses.find((v) => v.id === d.status)!.name,
        nextAction: d.nextAction,
        nextFollowUp: d.nextFollowUp,
      });
    }
    if (member.role === "admin" && ownerMemberId) {
      await db
        .insert(projectGrants)
        .values({
          memberId: ownerMemberId,
          projectId: result.id,
          grantedBy: member.id,
        })
        .onConflictDoNothing();
      if (ownerMemberId !== previous?.ownerMemberId)
        await audit(db, member, "指定项目跟进成员", "project", result.id, {
          before: previous?.ownerMemberId || null,
          after: ownerMemberId,
        });
    }
    await audit(db, member, id ? "编辑项目" : "新建项目", "project", result.id);
    return result;
  });
}

export async function addProgress(
  token: string | undefined,
  id: string,
  input: unknown,
) {
  const d = progressSchema.parse(input);
  return authenticated(token, async (db, member) => {
    await projectAccess(db, member, id, true);
    const dictionaries = await loadDictionaries(db, true);
    const [previous] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, id));
    if (!previous) throw new AppError(404, "项目不存在或当前账号无权访问");
    const status = d.status ?? previous.status;
    requireDictionaryValue(dictionaries, "statuses", status, previous.status);
    const statusName = dictionaries.statuses.find((v) => v.id === status)!.name;
    const planChanged =
      previous.nextAction !== d.nextAction ||
      previous.nextFollowUp !== d.nextFollowUp;
    if (
      d.recordKind === "progress" &&
      !d.content &&
      status === previous.status &&
      !d.attachmentIds.length &&
      !planChanged
    )
      throw new AppError(
        400,
        "请调整状态、填写进展、安排跟进或添加附件后再保存",
      );
    let contractChange: ProgressContractChange | null = null;
    if (d.contract) {
      const values = d.contract.values;
      if (values.companyId !== previous.companyId || values.projectId !== id)
        throw new AppError(400, "跟进记录只能维护当前项目的合同与财务");
      const [old] = d.contract.id
        ? await db
            .select()
            .from(contracts)
            .where(eq(contracts.id, d.contract.id))
            .for("update")
        : [];
      if (
        d.contract.id &&
        (!old || old.projectId !== id || old.companyId !== previous.companyId)
      )
        throw new AppError(404, "合同不存在或不属于当前项目");
      const saved = await writeContract(
        db,
        member,
        { ...values, version: d.contract.version },
        d.contract.id,
      );
      contractChange = {
        before: old ? contractSnapshot(old) : null,
        after: contractSnapshot(saved),
      };
    }
    const content =
      d.content ||
      (contractChange
        ? `${d.recordKind === "finance" ? "更新财务" : "更新合同"}：${contractChange.after.name}`
        : status !== previous.status
          ? `项目状态调整为 ${statusName}`
          : d.attachmentIds.length
            ? "补充跟进附件"
            : "更新下一步安排");
    // Only freshly uploaded materials owned by this member can be attached.
    // Lock in a stable order so concurrent submissions cannot bind the same file twice.
    const fileRows = d.attachmentIds.length
      ? await db
          .select()
          .from(attachments)
          .where(inArray(attachments.id, d.attachmentIds))
          .orderBy(attachments.id)
          .for("update")
      : [];
    if (
      fileRows.length !== d.attachmentIds.length ||
      fileRows.some(
        (f) =>
          f.companyId !== previous.companyId ||
          f.projectId !== id ||
          f.kind !== "material" ||
          f.contractId ||
          f.progressLogId ||
          f.uploadedBy !== member.id,
      )
    )
      throw new AppError(
        400,
        "附件不存在、已关联或不属于本次跟进，请重新选择文件",
      );
    const [project] = await db
      .update(projects)
      .set({
        status,
        latestProgress: content,
        nextAction: d.nextAction,
        nextFollowUp: d.nextFollowUp,
        progressUpdatedAt: new Date(),
        updatedAt: new Date(),
        version: sql`version + 1`,
      })
      .where(and(eq(projects.id, id), eq(projects.version, d.version)))
      .returning();
    if (!project) throw conflict();
    const [log] = await db
      .insert(progressLogs)
      .values({
        projectId: id,
        authorId: member.id,
        content,
        statusId: status,
        statusName,
        recordKind: d.recordKind,
        contractChange,
        nextAction: d.nextAction,
        nextFollowUp: d.nextFollowUp,
      })
      .returning();
    if (fileRows.length) {
      await db
        .update(attachments)
        .set({
          progressLogId: log.id,
          ...(d.attachmentTarget === "contract"
            ? {
                kind: "contract" as const,
                projectId: null,
                contractId: contractChange!.after.id,
              }
            : {}),
        })
        .where(inArray(attachments.id, d.attachmentIds));
    }
    await audit(db, member, "记录项目进展", "project", id, {
      logId: log.id,
      recordKind: d.recordKind,
      attachmentIds: d.attachmentIds,
      contractId: contractChange?.after.id || null,
    });
    return project;
  });
}

export async function saveContract(
  token: string | undefined,
  input: unknown,
  id?: string,
) {
  return authenticated(token, (db, member) =>
    writeContract(db, member, input, id),
  );
}

function contractSnapshot(c: typeof contracts.$inferSelect): ContractSnapshot {
  const {
    id,
    name,
    status,
    feeType,
    amount,
    received,
    invoiced,
    cost,
    paymentDue,
    terms,
  } = c;
  return {
    id,
    name,
    status,
    feeType,
    amount,
    received,
    invoiced,
    cost,
    paymentDue,
    terms,
  };
}

async function writeContract(
  db: Transaction,
  member: Member,
  input: unknown,
  id?: string,
) {
  const d = contractSchema.parse(input);
  const [company] = await db
    .select()
    .from(companies)
    .where(eq(companies.id, d.companyId));
  if (!company) throw new AppError(404, "客户不存在或无权访问");
  if (id) {
    const [old] = await db
      .select()
      .from(contracts)
      .where(eq(contracts.id, id))
      .for("update");
    if (!old || old.companyId !== d.companyId)
      throw new AppError(404, "合同不存在");
    if (old.projectId) await projectAccess(db, member, old.projectId, true);
    else requireAdmin(member);
  }
  if (d.projectId) {
    await projectAccess(db, member, d.projectId, true);
    const [p] = await db
      .select()
      .from(projects)
      .where(
        and(eq(projects.id, d.projectId), eq(projects.companyId, d.companyId)),
      );
    if (!p) throw new AppError(400, "关联合同的项目不属于该客户");
  } else requireAdmin(member);
  let result;
  if (id) {
    const { version } = versionSchema.parse(input);
    [result] = await db
      .update(contracts)
      .set({ ...d, version: sql`version + 1`, updatedAt: new Date() })
      .where(and(eq(contracts.id, id), eq(contracts.version, version)))
      .returning();
    if (!result) throw conflict();
  } else [result] = await db.insert(contracts).values(d).returning();
  await audit(
    db,
    member,
    id ? "编辑财务合同" : "新建财务合同",
    "contract",
    result.id,
  );
  return result;
}

export async function saveMember(
  token: string | undefined,
  input: unknown,
  id?: string,
) {
  const d = memberSchema.parse(input);
  const passwordHash = d.password
    ? await hashPassword(passwordSchema.parse(d.password))
    : undefined;
  return authenticated(token, async (db, actor) => {
    requireAdmin(actor);
    const selected = [...new Set(d.projectIds)];
    if (
      selected.length &&
      (await db.select().from(projects).where(inArray(projects.id, selected)))
        .length !== selected.length
    )
      throw new AppError(400, "授权项目不存在，请刷新后重试");
    if (id === actor.id) throw new AppError(400, "不能在此调整自己的账号权限");
    if (id) {
      const [old] = await db
        .select()
        .from(members)
        .where(eq(members.id, id))
        .for("update");
      if (!old) throw new AppError(404, "成员不存在");
      if (old.authSubject === "environment-admin")
        throw new AppError(400, "首位管理员由环境变量管理");
    } else if (!passwordHash)
      throw new AppError(400, "创建成员时请设置初始密码");
    const fields = {
      name: d.name,
      email: d.email,
      role: d.role,
      status: d.status,
      emailNotifications: d.emailNotifications,
      ...(d.webhookUrl !== undefined
        ? { webhookEncrypted: d.webhookUrl ? encrypt(d.webhookUrl) : null }
        : {}),
      ...(passwordHash
        ? {
            passwordHash,
            mustChangePassword: true,
            credentialVersion: sql`credential_version + 1`,
          }
        : {}),
    };
    let result;
    if (id) {
      const { version } = versionSchema.parse(input);
      [result] = await db
        .update(members)
        .set({ ...fields, version: sql`version + 1`, updatedAt: new Date() })
        .where(and(eq(members.id, id), eq(members.version, version)))
        .returning();
      if (!result) throw conflict();
    } else {
      [result] = await db
        .insert(members)
        .values({ ...fields, credentialVersion: 1, passwordHash })
        .returning();
    }
    await db.delete(projectGrants).where(eq(projectGrants.memberId, result.id));
    if (d.role !== "admin" && selected.length)
      await db.insert(projectGrants).values(
        selected.map((projectId) => ({
          memberId: result.id,
          projectId,
          grantedBy: actor.id,
        })),
      );
    if (passwordHash || d.status === "disabled")
      await db.delete(sessions).where(eq(sessions.memberId, result.id));
    await audit(
      db,
      actor,
      id ? "调整成员、角色与授权" : "创建成员",
      "member",
      result.id,
    );
    return memberView(result, selected);
  });
}

export async function saveSettings(token: string | undefined, input: unknown) {
  const d = settingsSchema.parse(input);
  return authenticated(token, async (db, member) => {
    requireAdmin(member);
    const { version, smtpPassword, nextRunAt, ...fields } = d;
    const [old] = await db
      .select()
      .from(notificationSettings)
      .where(eq(notificationSettings.id, 1));
    if (fields.emailEnabled && !smtpPassword && !old?.smtpPasswordEncrypted)
      throw new AppError(400, "首次启用邮件请配置 SMTP 密码");
    const [result] = await db
      .update(notificationSettings)
      .set({
        ...fields,
        nextRunAt: new Date(nextRunAt),
        ...(smtpPassword
          ? { smtpPasswordEncrypted: encrypt(smtpPassword) }
          : {}),
        version: sql`version + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationSettings.id, 1),
          eq(notificationSettings.version, version),
        ),
      )
      .returning();
    if (!result) throw conflict();
    await audit(db, member, "更新提醒与通知配置", "notification_settings");
    return { ok: true };
  });
}

export async function savePreferences(
  token: string | undefined,
  input: unknown,
) {
  const d = preferencesSchema.parse(input);
  return authenticated(token, async (db, member) => {
    const [result] = await db
      .update(members)
      .set({
        emailNotifications: d.emailNotifications,
        ...(d.webhookUrl !== undefined
          ? { webhookEncrypted: d.webhookUrl ? encrypt(d.webhookUrl) : null }
          : {}),
        version: sql`version + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(members.id, member.id), eq(members.version, d.version)))
      .returning();
    if (!result) throw conflict();
    await audit(db, member, "调整个人提醒渠道", "member", member.id);
    return memberView(result);
  });
}

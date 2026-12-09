import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { eq, inArray } from "drizzle-orm";
import { loadEnvironment } from "../scripts/environment";
import { getEnv } from "../src/lib/env";
import { getDb, getSql } from "../src/db/connection";
import {
  notificationSettings,
  notifications,
  notificationDeliveries,
} from "../src/db/schema";
import { scheduleReminders } from "../src/server/reminders";
import { createStorageClient } from "../src/lib/storage";
import type {
  Company,
  Project,
  Contract,
  MemberView,
  WorkspaceData,
  Reminder,
} from "../src/features/shared/types";
loadEnvironment();
const env = getEnv();
if (env.NODE_ENV === "production") throw new Error("业务验证仅在开发环境运行");
const base = `http://${env.APP_HOST}:${env.APP_PORT}`;
const prefix = `业务验证-${randomUUID()}`;
const db = postgres(env.databaseUrl, { max: 1 });
const storage = createStorageClient();
const companyIds: string[] = [],
  memberIds: string[] = [],
  objectKeys: string[] = [],
  entityIds: string[] = [];
const progressStatusIds: string[] = [];
let rootCookie = "",
  passed = 0;
async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  cookie = rootCookie,
  expected = 200,
): Promise<T> {
  const headers: Record<string, string> = { Origin: base, Cookie: cookie };
  if (body && !(body instanceof FormData))
    headers["Content-Type"] = "application/json";
  const r = await fetch(`${base}/api/${path}`, {
    method,
    headers,
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  assert.equal(r.status, expected, `${method} ${path}: ${text.slice(0, 500)}`);
  passed++;
  const value = text ? JSON.parse(text) : ({} as T);
  if (
    expected === 200 &&
    method === "POST" &&
    ["projects", "contracts"].includes(path) &&
    value.id
  )
    entityIds.push(value.id);
  return value;
}
async function signIn(email: string, password: string) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200, await r.clone().text());
  return r.headers.get("set-cookie")!.split(";")[0];
}
const tempPassword = "Initial-Test-Password-2026!",
  nextPassword = "Updated-Test-Password-2026!";
async function createUser(role: "editor" | "viewer", projectIds: string[]) {
  const m = await request<MemberView>("members", "POST", {
    name: `${prefix}-${role}`,
    email: `test-${randomUUID()}@example.invalid`,
    role,
    projectIds,
    status: "active",
    password: tempPassword,
    emailNotifications: false,
  });
  memberIds.push(m.id);
  const first = await signIn(m.email, tempPassword);
  await request("workspace", "GET", undefined, first, 403);
  await request(
    "auth/password",
    "POST",
    { currentPassword: tempPassword, password: nextPassword },
    first,
  );
  await request("me", "GET", undefined, first, 401);
  return { member: m, cookie: await signIn(m.email, nextPassword) };
}
async function freshMember(id: string) {
  return (await request<MemberView[]>("members")).find((m) => m.id === id)!;
}
async function editMember(m: MemberView, changes: Record<string, unknown>) {
  return request<MemberView>(`members/${m.id}`, "PATCH", {
    name: m.name,
    email: m.email,
    role: m.role,
    status: m.status,
    projectIds: m.projectIds,
    emailNotifications: m.emailNotifications,
    version: m.version,
    ...changes,
  });
}
async function upload(
  companyId: string,
  projectId: string | null,
  contractId: string | null,
  cookie: string,
  key = randomUUID(),
  name = "验证.txt",
  content = "private attachment",
  expected = 200,
) {
  const f = new FormData();
  f.set("companyId", companyId);
  f.set("kind", contractId ? "contract" : "material");
  if (projectId) f.set("projectId", projectId);
  if (contractId) f.set("contractId", contractId);
  f.set("key", key);
  f.set("file", new File([content], name));
  return request<{ id: string }>("files", "POST", f, cookie, expected);
}
async function download(id: string, cookie: string, status = 200) {
  const r = await fetch(`${base}/api/files/${id}`, {
    headers: { Cookie: cookie },
  });
  assert.equal(r.status, status, await r.clone().text());
  passed++;
  return r;
}
try {
  await request("workspace", "GET", undefined, "", 401);
  const page = await fetch(base, { redirect: "manual" });
  assert.equal(page.status, 307);
  assert.equal(page.headers.get("location"), "/login");
  passed++;
  const noOrigin = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(noOrigin.status, 403);
  passed++;
  rootCookie = await signIn(env.ADMIN_EMAIL!, env.ADMIN_PASSWORD!);
  const root = await request<MemberView>("me");
  assert.equal(root.isRoot, true);
  const company = await request<Company>("companies", "POST", {
    name: prefix,
    entityType: "company",
    track: "ai",
    serviceLevel: 1,
    participants: [{ name: root.name, memberId: root.id }],
  });
  companyIds.push(company.id);
  const another = await request<Company>("companies", "POST", {
    name: prefix + "-其他客户",
    entityType: "team",
    track: "unclassified",
    serviceLevel: 0,
    participants: [{ name: "外部同事", memberId: null }],
  });
  companyIds.push(another.id);
  const projectInput = {
    companyId: company.id,
    category: "financing",
    status: "paused",
    ownerMemberId: root.id,
    latestProgress: "初始进展",
    nextAction: "后续行动",
    nextFollowUp: null,
  };
  let p1 = await request<Project>("projects", "POST", {
    ...projectInput,
    name: "授权项目-A",
  });
  const p2 = await request<Project>("projects", "POST", {
    ...projectInput,
    name: "机密兄弟项目-B",
    category: "policy",
    status: "in_progress",
  });
  const editor = await createUser("editor", [p1.id]),
    viewer = await createUser("viewer", [p1.id]),
    sibling = await createUser("editor", [p2.id]),
    empty = await createUser("viewer", []);
  const currentCompany = (
    await request<WorkspaceData>("workspace")
  ).companies.find((c) => c.id === company.id)!;
  await request(`companies/${company.id}`, "PATCH", {
    ...currentCompany,
    participants: [
      { name: root.name, memberId: root.id },
      ...[editor, viewer, sibling].map((u) => ({
        name: u.member.name,
        memberId: u.member.id,
      })),
    ],
  });
  const emptyScope = await request<WorkspaceData>(
    "workspace",
    "GET",
    undefined,
    empty.cookie,
  );
  assert.equal(emptyScope.companies.length, 0);
  const editorScope = await request<WorkspaceData>(
    "workspace",
    "GET",
    undefined,
    editor.cookie,
  );
  assert.deepEqual(
    editorScope.companies[0].projects.map((p) => p.id),
    [p1.id],
  );
  assert.equal(editorScope.companies.length, 1);
  await request("companies", "POST", { name: "forbidden" }, editor.cookie, 403);
  await request("members", "GET", undefined, editor.cookie, 403);
  await request(`projects/${p2.id}`, "PATCH", { ...p2 }, editor.cookie, 404);
  await request(`projects/${p1.id}`, "PATCH", { ...p1 }, viewer.cookie, 403);
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    {
      version: p1.version,
      content: "本次项目进展",
      nextAction: "次日反馈",
      nextFollowUp: "2026-10-22",
      authorName: "伪造身份",
    },
    editor.cookie,
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    { version: 1, content: "旧版覆盖", nextAction: "", nextFollowUp: null },
    editor.cookie,
    409,
  );
  const after = await request<WorkspaceData>("workspace");
  const c = after.companies.find((c) => c.id === company.id)!;
  assert.equal(c.projects.find((p) => p.id === p2.id)!.version, 1);
  assert.equal(c.logs[0].authorName, editor.member.name);
  assert.equal(c.projects[0].latestProgress === "旧版覆盖", false);
  const contractInput = {
    companyId: company.id,
    projectId: p1.id,
    name: "项目A专属合同",
    status: "signed",
    feeType: "fixed",
    amount: "1000.10",
    received: "200.05",
    invoiced: "300.01",
    cost: "20.01",
    terms: "收费约定",
    paymentDue: null,
  };
  let contract = await request<Contract>(
    "contracts",
    "POST",
    contractInput,
    editor.cookie,
  );
  await request(
    "contracts",
    "POST",
    { ...contractInput, projectId: null },
    editor.cookie,
    403,
  );
  await request(
    "contracts",
    "POST",
    { ...contractInput, received: "1000.11" },
    editor.cookie,
    400,
  );
  const companyContract = await request<Contract>("contracts", "POST", {
    ...contractInput,
    projectId: null,
    name: "公司级机密合同",
  });
  const key = randomUUID();
  const file = await upload(company.id, p1.id, null, editor.cookie, key);
  objectKeys.push(`private/${file.id}`);
  const retry = await upload(company.id, p1.id, null, editor.cookie, key);
  assert.equal(file.id, retry.id);
  await upload(
    company.id,
    p1.id,
    null,
    editor.cookie,
    key,
    "不同文件.txt",
    "changed",
    409,
  );
  await upload(
    company.id,
    p1.id,
    null,
    editor.cookie,
    randomUUID(),
    "伪造.pdf",
    "not-pdf",
    400,
  );
  await upload(
    company.id,
    p1.id,
    null,
    viewer.cookie,
    randomUUID(),
    "拒绝.txt",
    "forbidden",
    403,
  );
  const contractUploadKey = randomUUID();
  const cf = await upload(
    company.id,
    null,
    contract.id,
    editor.cookie,
    contractUploadKey,
  );
  objectKeys.push(`private/${cf.id}`);
  const contractRetry = await upload(
    company.id,
    null,
    contract.id,
    editor.cookie,
    contractUploadKey,
  );
  assert.equal(contractRetry.id, cf.id, "重试合同附件不能重复上传");
  const contractFiles = await request<{ id: string; contractId: string }[]>(
    `files?companyId=${company.id}&kind=contract&contractId=${contract.id}`,
    "GET",
    undefined,
    viewer.cookie,
  );
  assert.deepEqual(contractFiles.map((f) => f.id), [cf.id]);
  assert.equal(contractFiles[0].contractId, contract.id);
  await download(cf.id, viewer.cookie);
  await download(cf.id, sibling.cookie, 404);
  await upload(
    company.id,
    null,
    contract.id,
    viewer.cookie,
    randomUUID(),
    "拒绝.txt",
    "forbidden",
    403,
  );
  const privateFile = await upload(company.id, null, null, rootCookie);
  objectKeys.push(`private/${privateFile.id}`);
  await download(file.id, viewer.cookie);
  await download(file.id, sibling.cookie, 404);
  await download(privateFile.id, viewer.cookie, 403);
  const list = await request<{ id: string }[]>(
    `files?companyId=${company.id}&kind=material`,
    "GET",
    undefined,
    viewer.cookie,
  );
  assert.deepEqual(
    list.map((f) => f.id),
    [file.id],
  );
  await request(
    `files?companyId=${another.id}&kind=material`,
    "GET",
    undefined,
    editor.cookie,
    404,
  );
  await request(
    `files?companyId=${company.id}&kind=contract&contractId=${companyContract.id}`,
    "GET",
    undefined,
    viewer.cookie,
    403,
  );
  const exportRes = await fetch(`${base}/api/export?kind=projects`, {
    headers: { Cookie: editor.cookie },
  });
  assert.equal(exportRes.status, 200);
  const bytes = new Uint8Array(await exportRes.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [239, 187, 191]);
  const csv = new TextDecoder().decode(bytes);
  assert(csv.includes("授权项目-A"));
  assert(!csv.includes("机密兄弟项目-B"));
  passed++;
  await upload(
    company.id,
    p1.id,
    null,
    editor.cookie,
    randomUUID(),
    "过大.txt",
    "x".repeat(20 * 1024 * 1024 + 1),
    413,
  );
  const [notice] = await getDb()
    .insert(notifications)
    .values({
      memberId: editor.member.id,
      projectIds: [p1.id, p2.id],
      cycleAt: new Date(),
    })
    .returning();
  const scopedNotices = await request<Reminder[]>(
    "notifications",
    "GET",
    undefined,
    editor.cookie,
  );
  assert.deepEqual(
    scopedNotices.find((n) => n.id === notice.id)!.projects.map((p) => p.id),
    [p1.id],
  );
  await request(
    `notifications/${notice.id}`,
    "PATCH",
    undefined,
    editor.cookie,
  );
  const readNotices = await request<Reminder[]>(
    "notifications",
    "GET",
    undefined,
    editor.cookie,
  );
  assert(readNotices.find((n) => n.id === notice.id)!.readAt);
  const rollback = new Error("rollback reminders");
  try {
    await getDb().transaction(async (tx) => {
      const now = new Date("2099-01-01T00:00:00Z");
      await tx
        .update(notificationSettings)
        .set({
          enabled: true,
          nextRunAt: now,
          emailEnabled: false,
          webhookEnabled: false,
        })
        .where(eq(notificationSettings.id, 1));
      await scheduleReminders(now, tx);
      const rows = await tx
        .select()
        .from(notifications)
        .where(
          inArray(notifications.memberId, [
            editor.member.id,
            viewer.member.id,
            sibling.member.id,
            empty.member.id,
          ]),
        );
      const generated = rows.filter((r) => r.id !== notice.id);
      assert.equal(generated.length, 3);
      assert.deepEqual(
        generated.find((r) => r.memberId === editor.member.id)!.projectIds,
        [p1.id],
      );
      assert.deepEqual(
        generated.find((r) => r.memberId === sibling.member.id)!.projectIds,
        [p2.id],
      );
      assert.equal(await scheduleReminders(now, tx), 0);
      const deliveries = await tx
        .select()
        .from(notificationDeliveries)
        .where(
          inArray(
            notificationDeliveries.notificationId,
            generated.map((r) => r.id),
          ),
        );
      assert.equal(deliveries.length, 3);
      assert(
        deliveries.every((d) => d.channel === "inapp" && d.status === "sent"),
      );
      passed += 5;
      throw rollback;
    });
  } catch (e) {
    if (e !== rollback) throw e;
  }
  // Unified follow-up: status, files and actual financial values commit together.
  const followUp = (changes: Record<string, unknown> = {}) => ({
    version: p1.version,
    status: p1.status,
    content: "本次跟进",
    nextAction: "待安排",
    nextFollowUp: null,
    ...changes,
  });
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp(),
    viewer.cookie,
    403,
  );
  await request(
    `projects/${p2.id}/progress`,
    "POST",
    followUp(),
    editor.cookie,
    404,
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ status: "missing-status" }),
    editor.cookie,
    400,
  );
  const state = await request<{ id: string }>("dictionaries/statuses", "POST", {
    name: `${prefix}-已交付`,
    sortOrder: 990,
    enabled: true,
    closed: true,
    description: "跟进验证",
    priority: 0,
  });
  progressStatusIds.push(state.id);
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ status: state.id, content: "" }),
    editor.cookie,
  );
  assert.equal(p1.status, state.id);
  assert(
    p1.latestProgress.includes("项目状态调整为"),
    "只选择状态也应生成跟进摘要",
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ content: "" }),
    editor.cookie,
    400,
  );
  const renamed = `${prefix}-交付归档`;
  await request(`dictionaries/statuses/${state.id}`, "PATCH", {
    name: renamed,
    sortOrder: 990,
    enabled: false,
    closed: true,
    description: "停用",
    priority: 0,
    version: 1,
  });
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ content: "保留停用状态" }),
    editor.cookie,
  );
  let unified = (await request<WorkspaceData>("workspace")).companies.find(
    (c) => c.id === company.id,
  )!;
  assert(
    unified.logs.some((l) => l.statusName === `${prefix}-已交付`),
    "历史状态名称不能被字典改名覆盖",
  );
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ status: "in_progress" }),
    editor.cookie,
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ status: state.id }),
    editor.cookie,
    400,
  );
  const evidence = await upload(
    company.id,
    p1.id,
    null,
    editor.cookie,
    randomUUID(),
    "收款凭证.txt",
    "receipt evidence",
  );
  const signedDoc = await upload(
    company.id,
    p1.id,
    null,
    editor.cookie,
    randomUUID(),
    "签署合同.pdf",
    "%PDF-1.4\n%%EOF",
  );
  const wrongProjectFile = await upload(company.id, p2.id, null, rootCookie);
  objectKeys.push(
    ...[evidence, signedDoc, wrongProjectFile].map((f) => `private/${f.id}`),
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ attachmentIds: [wrongProjectFile.id] }),
    editor.cookie,
    400,
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ attachmentIds: [evidence.id, evidence.id] }),
    editor.cookie,
    400,
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ recordKind: "finance" }),
    editor.cookie,
    400,
  );
  const financial = (received: string, version = contract.version) => ({
    id: contract.id,
    version,
    values: { ...contract, received },
  });
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({
      recordKind: "finance",
      contract: financial("1001"),
    }),
    editor.cookie,
    400,
  );
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({
      version: 1,
      recordKind: "finance",
      contract: financial("400.05"),
      attachmentIds: [evidence.id],
    }),
    editor.cookie,
    409,
  );
  unified = (await request<WorkspaceData>("workspace")).companies.find(
    (c) => c.id === company.id,
  )!;
  assert.equal(
    unified.contracts.find((c) => c.id === contract.id)!.received,
    "200.05",
    "项目版本冲突必须回滚财务修改",
  );
  const [unbound] =
    await db`select progress_log_id from attachments where id=${evidence.id}`;
  assert.equal(unbound.progress_log_id, null, "冲突不能提前关联附件");
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({
      recordKind: "finance",
      content: "",
      contract: financial("400.05"),
      attachmentIds: [evidence.id],
    }),
    editor.cookie,
  );
  unified = (
    await request<WorkspaceData>("workspace", "GET", undefined, viewer.cookie)
  ).companies.find((c) => c.id === company.id)!;
  const moneyLog = unified.logs.find((l) =>
    l.attachments.some((f) => f.id === evidence.id),
  )!;
  assert.equal(moneyLog.recordKind, "finance");
  assert.equal(moneyLog.contractChange!.before!.received, "200.05");
  assert.equal(moneyLog.contractChange!.after.received, "400.05");
  assert(p1.latestProgress.includes("更新财务"));
  assert.equal(
    unified.contracts.find((c) => c.id === contract.id)!.received,
    "400.05",
    "财务汇总应读取实际更新后的合同金额",
  );
  const versionBeforeConflict = p1.version;
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({
      recordKind: "contract",
      contract: financial("500.05"),
      attachmentIds: [signedDoc.id],
      attachmentTarget: "contract",
    }),
    editor.cookie,
    409,
  );
  unified = (await request<WorkspaceData>("workspace")).companies.find(
    (c) => c.id === company.id,
  )!;
  assert.equal(
    unified.projects.find((p) => p.id === p1.id)!.version,
    versionBeforeConflict,
  );
  contract = unified.contracts.find((c) => c.id === contract.id)!;
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({
      recordKind: "contract",
      content: "签署文件已收到",
      contract: financial("500.05"),
      attachmentIds: [signedDoc.id],
      attachmentTarget: "contract",
    }),
    editor.cookie,
  );
  const preview = await fetch(`${base}/api/files/${signedDoc.id}?preview=1`, {
    headers: { Cookie: viewer.cookie },
  });
  assert.equal(preview.status, 200);
  assert(preview.headers.get("content-disposition")!.startsWith("inline;"));
  await download(signedDoc.id, viewer.cookie);
  await download(signedDoc.id, sibling.cookie, 404);
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({ attachmentIds: [evidence.id] }),
    editor.cookie,
    400,
  );
  p1 = await request<Project>(
    `projects/${p1.id}/progress`,
    "POST",
    followUp({
      recordKind: "contract",
      content: "新收费事项",
      contract: { values: { ...contractInput, name: `${prefix}-新增事项` } },
    }),
    editor.cookie,
  );
  unified = (await request<WorkspaceData>("workspace")).companies.find(
    (c) => c.id === company.id,
  )!;
  const newContract = unified.contracts.find(
    (c) => c.name === `${prefix}-新增事项`,
  )!;
  entityIds.push(newContract.id);
  assert(
    unified.logs.some(
      (l) =>
        l.contractChange?.after.id === newContract.id &&
        l.contractChange.before === null,
    ),
  );
  contract = unified.contracts.find((c) => c.id === contract.id)!;
  passed += 16;
  contract = await request<Contract>(`contracts/${contract.id}`, "PATCH", {
    ...contract,
    projectId: p2.id,
  });
  await download(cf.id, editor.cookie, 404);
  await download(cf.id, viewer.cookie, 404);
  await download(cf.id, sibling.cookie);
  await download(signedDoc.id, viewer.cookie, 404);
  const movedScope = (
    await request<WorkspaceData>("workspace", "GET", undefined, viewer.cookie)
  ).companies.find((c) => c.id === company.id)!;
  assert.equal(
    movedScope.logs.find((l) => l.id === moneyLog.id)!.contractChange,
    null,
    "合同转移后历史不得暴露财务数据",
  );
  assert(
    !movedScope.logs.some((l) =>
      l.attachments.some((f) => f.id === signedDoc.id),
    ),
  );
  const revoke = await freshMember(editor.member.id);
  await editMember(revoke, { projectIds: [] });
  await request(
    `projects/${p1.id}/progress`,
    "POST",
    {
      version: p1.version,
      content: "撤销后写入",
      nextAction: "",
      nextFollowUp: null,
    },
    editor.cookie,
    404,
  );
  await download(file.id, editor.cookie, 404);
  const revoked = await request<WorkspaceData>(
    "workspace",
    "GET",
    undefined,
    editor.cookie,
  );
  assert.equal(revoked.companies.length, 0);
  const revokedNotices = await request<Reminder[]>(
    "notifications",
    "GET",
    undefined,
    editor.cookie,
  );
  assert.equal(revokedNotices.length, 0);
  const disabling = await freshMember(viewer.member.id);
  await editMember(disabling, { status: "disabled" });
  await request("workspace", "GET", undefined, viewer.cookie, 401);
  const self = await request<MemberView>("me");
  await request(
    `members/${self.id}`,
    "PATCH",
    {
      name: self.name,
      email: self.email,
      role: "viewer",
      status: "disabled",
      projectIds: [],
      version: self.version,
    },
    rootCookie,
    400,
  );
  await request(
    "preferences",
    "PUT",
    {
      version: self.version,
      emailNotifications: false,
      webhookUrl: "https://example.invalid/webhook",
    },
    rootCookie,
    400,
  );
  const peer = await freshMember(sibling.member.id);
  await editMember(peer, { password: "Reset-Test-Password-2026!" });
  await request("me", "GET", undefined, sibling.cookie, 401);
  await request("auth/logout", "POST", undefined, rootCookie);
  await request("me", "GET", undefined, rootCookie, 401);
  console.log(
    `PASS: ${passed} 项真实 HTTP / PG 业务检查；权限、会话、并发版本、合同改关联、文件幂等、私有下载、CSV、提醒去重及范围裁剪均通过。未向外部渠道发送消息。`,
  );
} finally {
  if (rootCookie)
    await fetch(`${base}/api/auth/logout`, {
      method: "POST",
      headers: { Origin: base, Cookie: rootCookie },
    }).catch(() => {});
  // Delete only this run's fixture records and private objects.
  for (const key of objectKeys)
    await storage
      .send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
      .catch(() => {});
  if (companyIds.length)
    await db.begin(async (tx) => {
      const ps =
        await tx`select id from projects where company_id in ${tx(companyIds)}`;
      const pids = ps.map((p) => p.id);
      await tx`delete from upload_receipts where attachment_id in (select id from attachments where company_id in ${tx(companyIds)})`;
      await tx`delete from attachments where company_id in ${tx(companyIds)}`;
      await tx`delete from contracts where company_id in ${tx(companyIds)}`;
      if (pids.length) {
        await tx`delete from progress_logs where project_id in ${tx(pids)}`;
        await tx`delete from project_grants where project_id in ${tx(pids)}`;
      }
      await tx`delete from projects where company_id in ${tx(companyIds)}`;
      await tx`delete from companies where id in ${tx(companyIds)}`;
    });
  if (memberIds.length) {
    await db`delete from audit_logs where actor_id in ${db(memberIds)} or entity_id in ${db(memberIds)}`;
    await db`delete from members where id in ${db(memberIds)}`;
  }
  if (progressStatusIds.length) {
    await db`delete from status_options where id in ${db(progressStatusIds)}`;
    await db`delete from audit_logs where metadata->>'key' in ${db(progressStatusIds)}`;
  }
  const fixtureEntities = [
    ...entityIds,
    ...companyIds,
    ...objectKeys.map((k) => k.split("/").pop()!),
  ];
  if (fixtureEntities.length)
    await db`delete from audit_logs where entity_id in ${db(fixtureEntities)}`;
  storage.destroy();
  await db.end();
  await getSql().end();
}

import assert from "node:assert/strict";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { loadEnvironment } from "../scripts/environment";
import { getEnv } from "../src/lib/env";
import { getDb, getSql } from "../src/db/connection";
import { notificationSettings, notifications } from "../src/db/schema";
import { scheduleReminders } from "../src/server/reminders";
import type {
  Company,
  MemberView,
  Project,
  WorkspaceData,
} from "../src/features/shared/types";

loadEnvironment();
const env = getEnv();
if (env.NODE_ENV === "production") throw new Error("仅用于开发验证");
const base = `http://${env.APP_HOST}:${env.APP_PORT}`;
const db = postgres(env.databaseUrl, { max: 1, onnotice: () => {} });
const prefix = `跟进成员验证-${crypto.randomUUID()}`;
const memberIds: string[] = [];
let cookie = "",
  companyId = "",
  checks = 0;
async function login(email: string, password: string) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(r.status, 200);
  return r.headers.get("set-cookie")!.split(";")[0];
}
async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  expected = 200,
  session = cookie,
): Promise<T> {
  const r = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      Origin: base,
      Cookie: session,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  assert.equal(r.status, expected, `${method} ${path}: ${text.slice(0, 500)}`);
  checks++;
  return JSON.parse(text) as T;
}
async function member(id: string) {
  return (await request<MemberView[]>("members")).find((m) => m.id === id)!;
}
async function editMember(id: string, changes: Record<string, unknown>) {
  const m = await member(id);
  return request<MemberView>(`members/${id}`, "PATCH", { ...m, ...changes });
}
async function createMember(role: "editor" | "viewer", status = "active") {
  const password = "Owner-Integration-Password-2026!";
  const m = await request<MemberView>("members", "POST", {
    name: prefix + "-同名",
    email: `${crypto.randomUUID()}@example.invalid`,
    password,
    role,
    status,
    projectIds: [],
  });
  memberIds.push(m.id);
  if (status !== "active") return { ...m, cookie: "" };
  const first = await login(m.email, password);
  await request(
    "auth/password",
    "POST",
    { currentPassword: password, password: password + "New" },
    200,
    first,
  );
  return { ...m, cookie: await login(m.email, password + "New") };
}
async function getProject(id: string) {
  return (await request<WorkspaceData>("workspace")).companies
    .flatMap((c) => c.projects)
    .find((p) => p.id === id)!;
}
try {
  cookie = await login(env.ADMIN_EMAIL!, env.ADMIN_PASSWORD!);
  const root = await request<MemberView>("me");
  const a = await createMember("editor"),
    b = await createMember("editor"),
    c = await createMember("editor"),
    viewer = await createMember("viewer"),
    disabled = await createMember("editor", "disabled");
  const company = await request<Company>("companies", "POST", {
    name: prefix,
    entityType: "company",
    track: "ai",
    serviceLevel: 0,
    participants: [{ memberId: root.id, name: root.name }],
  });
  companyId = company.id;
  const input = {
    companyId,
    name: prefix,
    category: "other",
    status: "in_progress",
    ownerMemberId: a.id,
    nextFollowUp: null,
  };
  await request(
    "projects",
    "POST",
    { ...input, ownerMemberId: null, ownerName: "随便填写" },
    400,
  );
  for (const id of [viewer.id, disabled.id, crypto.randomUUID()])
    await request("projects", "POST", { ...input, ownerMemberId: id }, 400);
  let p = await request<Project>("projects", "POST", {
    ...input,
    ownerName: "伪造姓名",
  });
  assert.equal(p.ownerName, a.name, "姓名只能由账号解析");
  assert.ok(
    (await member(a.id)).projectIds.includes(p.id),
    "指定成员自动获得项目授权",
  );
  const scope = await request<WorkspaceData>(
    "workspace",
    "GET",
    undefined,
    200,
    a.cookie,
  );
  assert.equal(scope.companies[0].projects[0].ownerMemberId, a.id);
  assert.equal(scope.companies[0].projects[0].ownerAvailable, true);
  await request(
    `projects/${p.id}`,
    "PATCH",
    { ...input, ownerMemberId: b.id, version: p.version },
    403,
    a.cookie,
  );
  p = await request<Project>(
    `projects/${p.id}`,
    "PATCH",
    { ...input, latestProgress: "负责人可以跟进", version: p.version },
    200,
    a.cookie,
  );
  await editMember(a.id, { name: prefix + "-已改名" });
  assert.equal((await getProject(p.id)).ownerName, prefix + "-已改名");
  const csv = await fetch(`${base}/api/export?kind=projects`, {
    headers: { Cookie: cookie },
  });
  assert.ok((await csv.text()).includes(prefix + "-已改名"));
  const versionBefore = p.version;
  p = await request<Project>(`projects/${p.id}`, "PATCH", {
    ...input,
    ownerMemberId: b.id,
    version: p.version,
  });
  assert.ok((await member(b.id)).projectIds.includes(p.id));
  assert.ok(
    (await member(a.id)).projectIds.includes(p.id),
    "转派不会静默移除旧成员授权",
  );
  await request(
    `projects/${p.id}`,
    "PATCH",
    { ...input, ownerMemberId: c.id, version: versionBefore },
    409,
  );
  assert.deepEqual(
    (await member(c.id)).projectIds,
    [],
    "版本冲突时不会顺带授予权限",
  );
  assert.equal(
    (await getProject(p.id)).ownerMemberId,
    b.id,
    "同名成员仍按 ID 区分",
  );
  const rollback = new Error("rollback owner reminders");
  async function reminder(expected: boolean) {
    try {
      await getDb().transaction(async (tx) => {
        const now = new Date();
        await tx
          .update(notificationSettings)
          .set({
            enabled: true,
            emailEnabled: false,
            webhookEnabled: false,
            nextRunAt: now,
          })
          .where(eq(notificationSettings.id, 1));
        await scheduleReminders(now, tx);
        const rows = await tx
          .select()
          .from(notifications)
          .where(eq(notifications.memberId, b.id));
        assert.equal(
          rows.some((n) => n.projectIds.includes(p.id)),
          expected,
          "跟进人按当前授权接收提醒，无需再加入客户参与名单",
        );
        checks++;
        throw rollback;
      });
    } catch (e) {
      if (e !== rollback) throw e;
    }
  }
  await reminder(true);
  await editMember(b.id, { projectIds: [] });
  assert.equal((await getProject(p.id)).ownerAvailable, false);
  assert.equal(
    (await request<WorkspaceData>("workspace", "GET", undefined, 200, b.cookie))
      .companies.length,
    0,
  );
  await request(
    `projects/${p.id}/progress`,
    "POST",
    {
      version: p.version,
      content: "已撤权",
      nextAction: "",
      nextFollowUp: null,
    },
    404,
    b.cookie,
  );
  await reminder(false);
  p = await request<Project>(`projects/${p.id}`, "PATCH", {
    ...input,
    ownerMemberId: b.id,
    version: p.version,
  });
  await reminder(true);
  await editMember(b.id, { role: "viewer" });
  assert.equal((await getProject(p.id)).ownerAvailable, false);
  await request(
    `projects/${p.id}`,
    "PATCH",
    { ...input, ownerMemberId: b.id, version: p.version },
    400,
  );
  await request(
    `projects/${p.id}/progress`,
    "POST",
    {
      version: p.version,
      content: "只读越权",
      nextAction: "",
      nextFollowUp: null,
    },
    403,
    b.cookie,
  );
  await reminder(false);
  await editMember(b.id, { role: "editor", status: "disabled" });
  await request("workspace", "GET", undefined, 401, b.cookie);
  assert.equal((await getProject(p.id)).ownerAvailable, false);
  // Legacy unmatched text stays visible and can still receive ordinary progress updates.
  await db`update projects set owner_member_id=null,owner_name='旧外部联系人' where id=${p.id}`;
  assert.equal((await getProject(p.id)).ownerName, "旧外部联系人");
  await request(
    `projects/${p.id}`,
    "PATCH",
    { ...input, ownerMemberId: null, version: p.version },
    400,
  );
  p = await request<Project>(
    `projects/${p.id}`,
    "PATCH",
    {
      ...input,
      ownerMemberId: null,
      latestProgress: "历史项目仍可更新",
      version: p.version,
    },
    200,
    a.cookie,
  );
  p = await request<Project>(`projects/${p.id}`, "PATCH", {
    ...input,
    ownerMemberId: root.id,
    version: p.version,
  });
  assert.equal((await getProject(p.id)).ownerAvailable, true);
  const audits =
    await db`select metadata from audit_logs where entity_id=${p.id} and action='指定项目跟进成员'`;
  assert.ok(audits.some((r) => r.metadata.after === b.id));
  console.log(
    `PASS: ${checks} 项跟进成员 HTTP / PG 检查，包含同名区分、自动授权、转派权限、改名、停用撤权、实际提醒、旧姓名保留和并发回滚。`,
  );
} finally {
  await db.begin(async (tx) => {
    if (companyId) {
      const projects =
        await tx`select id from projects where company_id=${companyId}`;
      for (const p of projects) {
        await tx`delete from progress_logs where project_id=${p.id}`;
        await tx`delete from audit_logs where entity_id=${p.id}`;
      }
      await tx`delete from projects where company_id=${companyId}`;
      await tx`delete from audit_logs where entity_id=${companyId}`;
      await tx`delete from companies where id=${companyId}`;
    }
    if (memberIds.length) {
      await tx`delete from audit_logs where actor_id in ${tx(memberIds)} or entity_id in ${tx(memberIds)}`;
      await tx`delete from members where id in ${tx(memberIds)}`;
    }
  });
  await db.end();
  await getSql().end();
}

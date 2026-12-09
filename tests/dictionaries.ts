import assert from "node:assert/strict";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import { loadEnvironment } from "../scripts/environment";
import { getEnv } from "../src/lib/env";
import { getDb, getSql } from "../src/db/connection";
import { notificationSettings, notifications } from "../src/db/schema";
import { scheduleReminders } from "../src/server/reminders";
import {
  catalogView,
  type Dictionaries,
  type DictionaryEntry,
  type DictionaryKind,
} from "../src/features/shared/catalog";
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
const db = postgres(env.databaseUrl, { max: 1 });
const prefix = `字典验证-${crypto.randomUUID()}`;
const created: { kind: DictionaryKind; id: string }[] = [];
let cookie = "",
  companyId = "",
  memberId = "",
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
async function entry(kind: DictionaryKind, id: string) {
  return (await request<Dictionaries>("dictionaries"))[kind].find(
    (d) => d.id === id,
  )!;
}
async function patch(
  kind: DictionaryKind,
  id: string,
  changes: Partial<DictionaryEntry>,
  expected = 200,
) {
  return request(
    `dictionaries/${kind}/${id}`,
    "PATCH",
    { ...(await entry(kind, id)), ...changes },
    expected,
  );
}
async function csv(kind: string) {
  const response = await fetch(`${base}/api/export?kind=${kind}`, {
    headers: { Cookie: cookie },
  });
  assert.equal(response.status, 200);
  checks++;
  return response.text();
}
try {
  cookie = await login(env.ADMIN_EMAIL!, env.ADMIN_PASSWORD!);
  const root = await request<MemberView>("me");
  const original = await request<Dictionaries>("dictionaries");
  for (const kind of [
    "tracks",
    "categories",
    "levels",
    "statuses",
  ] as DictionaryKind[]) {
    const result = await request<{ id: string }>(
      `dictionaries/${kind}`,
      "POST",
      {
        name: `${prefix}-${kind}`,
        description: "测试说明",
        enabled: true,
        closed: false,
        sortOrder: 15,
        priority: kind === "levels" ? 999 : 0,
      },
    );
    created.push({ kind, id: result.id });
  }
  const ids = Object.fromEntries(created.map((r) => [r.kind, r.id])) as Record<
    DictionaryKind,
    string
  >;
  assert.ok(Number(ids.levels) > 3, "新等级不再限制为三星");
  const cInput = {
    name: prefix,
    entityType: "company",
    track: ids.tracks,
    serviceLevel: Number(ids.levels),
    participants: [{ name: root.name, memberId: root.id }],
  };
  const company = await request<Company>("companies", "POST", cInput);
  companyId = company.id;
  const pInput = {
    companyId,
    name: prefix + "-项目",
    category: ids.categories,
    status: ids.statuses,
    ownerMemberId: root.id,
    latestProgress: "",
    nextAction: "",
    nextFollowUp: null,
  };
  let project = await request<Project>("projects", "POST", pInput);
  await request(
    "companies",
    "POST",
    { ...cInput, track: "nonexistent-option" },
    400,
  );
  await request(
    "projects",
    "POST",
    { ...pInput, category: "nonexistent-option" },
    400,
  );
  const before = await entry("tracks", ids.tracks);
  await patch("tracks", ids.tracks, { name: prefix + "-新赛道", sortOrder: 0 });
  await request(
    `dictionaries/tracks/${ids.tracks}`,
    "PATCH",
    { ...before, name: "过时覆盖" },
    409,
  );
  await patch("tracks", ids.tracks, { name: original.tracks[0].name }, 400);
  const workspace = await request<WorkspaceData>("workspace");
  assert.equal(
    workspace.companies.find((c) => c.id === companyId)!.track,
    ids.tracks,
  );
  assert.equal(
    workspace.dictionaries.tracks.find((d) => d.id === ids.tracks)!.sortOrder,
    0,
  );
  assert.ok(
    workspace.dictionaries.tracks.every(
      (d, i, rows) => i === 0 || rows[i - 1].sortOrder <= d.sortOrder,
    ),
    "排序生效，同序号允许按 ID 排序",
  );
  assert.equal(
    catalogView(workspace.dictionaries).isPriority(company.serviceLevel),
    true,
  );
  assert.ok(
    (await csv("companies")).includes(prefix + "-新赛道"),
    "导出使用新名称",
  );
  assert.ok(
    (await csv("summary")).includes(prefix + "-levels"),
    "汇总使用最高优先等级名称",
  );
  for (const kind of [
    "tracks",
    "categories",
    "levels",
    "statuses",
  ] as DictionaryKind[])
    await patch(kind, ids[kind], { enabled: false });
  await request("companies", "POST", cInput, 400);
  await request("companies", "POST", { ...cInput, track: "ai" }, 400);
  await request("projects", "POST", { ...pInput, category: "policy" }, 400);
  await request("projects", "POST", pInput, 400);
  await request(`companies/${companyId}`, "PATCH", {
    ...cInput,
    version: company.version,
    contact: "可保留已停用选项",
  });
  project = await request<Project>(`projects/${project.id}`, "PATCH", {
    ...pInput,
    version: project.version,
    nextAction: "已停用仍可继续跟进",
  });
  assert.ok((await csv("open")).includes(pInput.name), "停用状态不会结束项目");
  // Check the actual scheduler under rollback, without changing real settings or sending messages.
  const rollback = new Error("rollback reminder verification");
  async function reminderContainsProject(expected: boolean) {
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
          .where(eq(notifications.memberId, root.id));
        assert.equal(
          rows.some((n) => n.projectIds.includes(project.id)),
          expected,
        );
        checks++;
        throw rollback;
      });
    } catch (e) {
      if (e !== rollback) throw e;
    }
  }
  await reminderContainsProject(true);
  await patch("statuses", ids.statuses, { closed: true });
  assert.ok(
    !(await csv("open")).includes(pInput.name),
    "自定义结束状态退出未完成导出",
  );
  await reminderContainsProject(false);
  await patch("statuses", ids.statuses, { enabled: true, closed: false });
  assert.ok((await csv("open")).includes(pInput.name));
  await reminderContainsProject(true);
  const password = "Dictionary-Viewer-Test-2026!";
  const viewer = await request<MemberView>("members", "POST", {
    name: prefix,
    email: `${crypto.randomUUID()}@example.invalid`,
    password,
    role: "viewer",
    projectIds: [],
    status: "active",
  });
  memberId = viewer.id;
  let viewerCookie = await login(viewer.email, password);
  await request(
    "auth/password",
    "POST",
    { currentPassword: password, password: password + "New" },
    200,
    viewerCookie,
  );
  viewerCookie = await login(viewer.email, password + "New");
  await request("dictionaries", "GET", undefined, 200, viewerCookie);
  await request(
    "dictionaries/tracks",
    "POST",
    { name: "越权", enabled: true, sortOrder: 0 },
    403,
    viewerCookie,
  );
  await request(
    `dictionaries/statuses/${ids.statuses}`,
    "PATCH",
    { ...(await entry("statuses", ids.statuses)), closed: true },
    403,
    viewerCookie,
  );
  await request(
    "dictionaries/unknown",
    "POST",
    { name: "未知", enabled: true, sortOrder: 0 },
    404,
  );
  // Database foreign keys protect associations even when bypassing the HTTP API.
  await assert.rejects(
    db`update companies set service_level=2147483647 where id=${companyId}`,
    /companies_service_level_level_options_id_fk/,
  );
  checks++;
  console.log(
    `PASS: ${checks} 项字典 HTTP / PG 检查，包含改名、排序、自定义等级、停用保留、并发冲突、权限、状态联动、实际提醒调度和外键。`,
  );
} finally {
  await db.begin(async (tx) => {
    const projectRows = companyId
      ? await tx`select id from projects where company_id=${companyId}`
      : [];
    for (const p of projectRows) {
      await tx`delete from progress_logs where project_id=${p.id}`;
      await tx`delete from audit_logs where entity_id=${p.id}`;
      await tx`delete from projects where id=${p.id}`;
    }
    if (companyId) {
      await tx`delete from audit_logs where entity_id=${companyId}`;
      await tx`delete from companies where id=${companyId}`;
    }
    if (memberId) {
      await tx`delete from audit_logs where entity_id=${memberId} or actor_id=${memberId}`;
      await tx`delete from members where id=${memberId}`;
    }
    for (const r of created) {
      const table = {
        tracks: "track_options",
        categories: "category_options",
        levels: "level_options",
        statuses: "status_options",
        policySubcategories: "policy_subcategory_options",
      }[r.kind];
      await tx`delete from ${tx(table)} where id=${r.kind === "levels" ? Number(r.id) : r.id}`;
      await tx`delete from audit_logs where entity_type='business_dictionary' and metadata->>'kind'=${r.kind} and metadata->>'key'=${r.id}`;
    }
  });
  await db.end();
  await getSql().end();
}

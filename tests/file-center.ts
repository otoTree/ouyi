import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { loadEnvironment } from "../scripts/environment";
import { getEnv } from "../src/lib/env";
import { createStorageClient } from "../src/lib/storage";
import type {
  Company,
  Project,
  Contract,
  MemberView,
  FileSearchPage,
} from "../src/features/shared/types";
import type { Dictionaries } from "../src/features/shared/catalog";

loadEnvironment();
const env = getEnv();
if (env.NODE_ENV === "production")
  throw new Error("文件中心验证仅在开发环境运行");
const base = `http://${env.APP_HOST}:${env.APP_PORT}`;
const prefix = `文件验证-${randomUUID()}`;
const db = postgres(env.databaseUrl, { max: 1 });
const storage = createStorageClient();
const companies: string[] = [],
  members: string[] = [],
  templates: string[] = [],
  objectKeys: string[] = [],
  entities: string[] = [];
let cookie = "",
  subId = "",
  checks = 0;

async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  session = cookie,
  expected = 200,
): Promise<T> {
  const response = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      Origin: base,
      Cookie: session,
      ...(body && !(body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  assert.equal(
    response.status,
    expected,
    `${method} ${path}: ${text.slice(0, 400)}`,
  );
  checks++;
  return JSON.parse(text);
}
async function login(email: string, password: string) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.headers.get("set-cookie")!.split(";")[0];
}
async function user(role: "editor" | "viewer", projectIds: string[]) {
  const password = "File-Test-Initial-2026!",
    next = "File-Test-Updated-2026!";
  const member = await request<MemberView>("members", "POST", {
    name: `${prefix}-${role}`,
    email: `file-${randomUUID()}@example.invalid`,
    password,
    role,
    status: "active",
    projectIds,
  });
  members.push(member.id);
  const first = await login(member.email, password);
  await request(
    "auth/password",
    "POST",
    { currentPassword: password, password: next },
    first,
  );
  return { member, cookie: await login(member.email, next) };
}
async function search(q = prefix, kind = "all", session = cookie, page = 1) {
  return request<FileSearchPage>(
    `files/search?${new URLSearchParams({ q, kind, page: String(page) })}`,
    "GET",
    undefined,
    session,
  );
}
async function upload(
  path: "files" | "templates",
  fields: Record<string, string>,
  session = cookie,
  name = `${prefix}.txt`,
  content = "template bytes",
  key = randomUUID(),
  expected = 200,
) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  body.set("file", new File([content], name));
  body.set("key", key);
  const result = await request<{ id: string }>(
    path,
    "POST",
    body,
    session,
    expected,
  );
  if (expected === 200 && !objectKeys.includes(`private/${result.id}`)) {
    objectKeys.push(`private/${result.id}`);
    entities.push(result.id);
    if (path === "templates") templates.push(result.id);
  }
  return result;
}
async function download(path: string, session: string, status = 200) {
  const response = await fetch(`${base}/api/${path}`, {
    headers: { Cookie: session },
  });
  assert.equal(response.status, status);
  checks++;
  return response;
}
try {
  await request("files/search", "GET", undefined, "", 401);
  cookie = await login(env.ADMIN_EMAIL!, env.ADMIN_PASSWORD!);
  const root = await request<MemberView>("me");
  const dict = await request<Dictionaries>("dictionaries");
  assert(dict.policySubcategories.some((d) => d.id === "innovation"));
  assert(dict.policySubcategories.some((d) => d.id === "leading_talent"));
  subId = (
    await request<{ id: string }>("dictionaries/policySubcategories", "POST", {
      name: prefix,
      sortOrder: 20,
      enabled: true,
    })
  ).id;
  const company = await request<Company>("companies", "POST", {
    name: prefix,
    entityType: "company",
    track: "ai",
    serviceLevel: 0,
    participants: [{ name: root.name, memberId: root.id }],
  });
  companies.push(company.id);
  entities.push(company.id);
  const second = await request<Company>("companies", "POST", {
    name: `${prefix}-另一客户`,
    entityType: "company",
    track: "ai",
    serviceLevel: 0,
    participants: [{ name: root.name, memberId: root.id }],
  });
  companies.push(second.id);
  entities.push(second.id);
  const input = {
    companyId: company.id,
    name: `${prefix}-政策项目`,
    category: "policy",
    policySubcategoryId: subId,
    status: "in_progress",
    ownerMemberId: root.id,
    nextFollowUp: null,
  };
  let project = await request<Project>("projects", "POST", input);
  entities.push(project.id);
  const hidden = await request<Project>("projects", "POST", {
    ...input,
    name: `${prefix}-秘密项目`,
    policySubcategoryId: null,
  });
  entities.push(hidden.id);
  const cross = await request<Project>("projects", "POST", {
    ...input,
    companyId: second.id,
    name: `${prefix}-跨客户`,
    policySubcategoryId: null,
  });
  entities.push(cross.id);
  const editor = await user("editor", [project.id]),
    viewer = await user("viewer", [project.id]),
    empty = await user("viewer", []);
  const logs =
    await db`select count(*)::int as n from progress_logs where project_id=${project.id}`;
  const progressTime = project.progressUpdatedAt;
  const stale = project;
  project = await request<Project>(
    `projects/${project.id}`,
    "PATCH",
    { ...project, description: "项目简介\n第二行" },
    editor.cookie,
  );
  assert.equal(project.description, "项目简介\n第二行");
  assert.equal(project.progressUpdatedAt, progressTime);
  assert.equal(
    (
      await db`select count(*)::int as n from progress_logs where project_id=${project.id}`
    )[0].n,
    logs[0].n,
  );
  await request(
    `projects/${project.id}`,
    "PATCH",
    { ...stale, description: "旧简介" },
    editor.cookie,
    409,
  );
  await request(
    `projects/${project.id}`,
    "PATCH",
    { ...project, description: "x".repeat(10001) },
    editor.cookie,
    400,
  );
  await request(
    `projects/${project.id}`,
    "PATCH",
    { ...project, description: "越权" },
    viewer.cookie,
    403,
  );
  await request(
    `projects/${hidden.id}`,
    "PATCH",
    { ...hidden, description: "越权" },
    editor.cookie,
    404,
  );
  const { description: _omit, ...legacy } = project;
  void _omit;
  project = await request<Project>(
    `projects/${project.id}`,
    "PATCH",
    legacy,
    editor.cookie,
  );
  assert.equal(
    project.description,
    "项目简介\n第二行",
    "旧客户端省略字段不能抹去简介",
  );
  await request(
    "projects",
    "POST",
    { ...input, policySubcategoryId: "missing" },
    cookie,
    400,
  );
  let entry = (
    await request<Dictionaries>("dictionaries")
  ).policySubcategories.find((d) => d.id === subId)!;
  await request(`dictionaries/policySubcategories/${subId}`, "PATCH", {
    ...entry,
    name: `${prefix}-改名`,
    enabled: false,
  });
  await request("projects", "POST", input, cookie, 400);
  project = await request<Project>(
    `projects/${project.id}`,
    "PATCH",
    project,
    editor.cookie,
  );
  const csv = await download(
    `export?kind=projects&policySubcategoryId=${subId}`,
    editor.cookie,
  );
  const csvText = await csv.text();
  assert(csvText.includes("项目简介"));
  assert(csvText.includes("第二行"));
  assert(csvText.includes(`政策服务·${prefix}-改名`));
  assert(!csvText.includes(hidden.name));
  project = await request<Project>(
    `projects/${project.id}`,
    "PATCH",
    { ...project, category: "market" },
    editor.cookie,
  );
  assert.equal(project.policySubcategoryId, null);
  entry = (
    await request<Dictionaries>("dictionaries")
  ).policySubcategories.find((d) => d.id === subId)!;
  await request(`dictionaries/policySubcategories/${subId}`, "PATCH", {
    ...entry,
    enabled: true,
  });
  project = await request<Project>(
    `projects/${project.id}`,
    "PATCH",
    {
      ...project,
      category: "policy",
      policySubcategoryId: subId,
      description: "",
    },
    editor.cookie,
  );
  assert.equal(project.description, "");

  const contractInput = {
    companyId: company.id,
    projectId: project.id,
    name: `${prefix}-无附件合同`,
    status: "draft",
    feeType: "fixed",
    amount: "0",
    received: "0",
    invoiced: "0",
    cost: "0",
    terms: "",
    paymentDue: null,
  };
  const contract = await request<Contract>("contracts", "POST", contractInput);
  entities.push(contract.id);
  assert.equal(
    (await search(contractInput.name, "contract_record", viewer.cookie))
      .items[0].id,
    contract.id,
    "未上传附件的合同也能搜索",
  );
  const hiddenContract = await request<Contract>("contracts", "POST", {
    ...contractInput,
    projectId: hidden.id,
    name: `${prefix}-隐藏合同`,
  });
  entities.push(hiddenContract.id);
  const companyContract = await request<Contract>("contracts", "POST", {
    ...contractInput,
    projectId: null,
    name: `${prefix}-公司合同`,
  });
  entities.push(companyContract.id);
  const material = await upload(
    "files",
    { companyId: company.id, projectId: project.id, kind: "material" },
    editor.cookie,
    `${prefix}-跟进.txt`,
  );
  project = await request<Project>(
    `projects/${project.id}/progress`,
    "POST",
    {
      version: project.version,
      content: "文件验证进展",
      nextAction: "",
      nextFollowUp: null,
      attachmentIds: [material.id],
    },
    editor.cookie,
  );
  const attachment = await upload(
    "files",
    { companyId: company.id, contractId: contract.id, kind: "contract" },
    cookie,
    `${prefix}-合同.txt`,
  );
  await upload("files", {
    companyId: company.id,
    projectId: hidden.id,
    kind: "material",
  });
  await upload("files", { companyId: company.id, kind: "material" });
  await upload("files", {
    companyId: company.id,
    contractId: companyContract.id,
    kind: "contract",
  });
  await upload("files", {
    companyId: second.id,
    projectId: cross.id,
    kind: "material",
  });

  const key = randomUUID();
  const template = await upload(
    "templates",
    {},
    cookie,
    `${prefix}-模板.txt`,
    "template bytes",
    key,
  );
  assert.equal(
    (
      await upload(
        "templates",
        {},
        cookie,
        `${prefix}-模板.txt`,
        "template bytes",
        key,
      )
    ).id,
    template.id,
  );
  await upload(
    "templates",
    {},
    cookie,
    `${prefix}-模板.txt`,
    "changed",
    key,
    409,
  );
  await upload(
    "templates",
    {},
    editor.cookie,
    `${prefix}.txt`,
    "x",
    randomUUID(),
    403,
  );
  await upload(
    "templates",
    {},
    viewer.cookie,
    `${prefix}.txt`,
    "x",
    randomUUID(),
    403,
  );
  await upload(
    "templates",
    {},
    cookie,
    `${prefix}.pdf`,
    "bad pdf",
    randomUUID(),
    400,
  );
  await upload("templates", {}, cookie, `${prefix}.txt`, "", randomUUID(), 413);
  await upload(
    "templates",
    {},
    cookie,
    `${prefix}.txt`,
    "x".repeat(20 * 1024 * 1024 + 1),
    randomUUID(),
    413,
  );
  const pdf = await upload(
    "templates",
    {},
    cookie,
    `${prefix}-预览.pdf`,
    "%PDF-1.4\n%%EOF",
  );
  assert(
    (await download(`templates/${pdf.id}?preview=1`, empty.cookie)).headers
      .get("content-disposition")
      ?.startsWith("inline"),
  );
  assert(
    (await download(`templates/${template.id}?preview=1`, empty.cookie)).headers
      .get("content-disposition")
      ?.startsWith("attachment"),
  );
  assert.equal(
    await (await download(`templates/${template.id}`, empty.cookie)).text(),
    "template bytes",
  );
  await download(`templates/${template.id}`, "", 401);
  const duplicate = await upload("templates", {}, cookie, `${prefix}-模板.txt`);
  assert.notEqual(duplicate.id, template.id);
  await upload("templates", {}, cookie, `${prefix}-AbC%_合同.txt`);
  assert.equal((await search(`${prefix}-abc%_`)).total, 1);
  assert.equal((await search("' OR 1=1 --")).total, 0);

  const rootResult = await search();
  const scoped = await search(prefix, "all", viewer.cookie);
  assert(rootResult.total > scoped.total);
  assert(
    scoped.items.some(
      (r) => r.id === contract.id && r.kind === "contract_record",
    ),
  );
  assert(scoped.items.some((r) => r.id === material.id));
  assert(
    !scoped.items.some(
      (r) => r.id === hiddenContract.id || r.id === companyContract.id,
    ),
  );
  assert(
    scoped.items.every(
      (r) => r.projectId === project.id || r.kind === "template",
    ),
  );
  const noGrants = await search(prefix, "all", empty.cookie);
  assert(noGrants.items.every((r) => r.kind === "template"));
  assert.equal(
    (await search(prefix, "contract_record", viewer.cookie)).total,
    1,
  );
  assert.equal((await search(prefix, "material", viewer.cookie)).total, 1);
  assert.equal((await search(cross.name, "material")).total, 1);
  assert.equal((await search(cross.name, "material", viewer.cookie)).total, 0);
  assert.equal(
    (
      await request<FileSearchPage>("templates", "GET", undefined, empty.cookie)
    ).items.every((r) => r.kind === "template"),
    true,
  );
  assert(!JSON.stringify(rootResult).includes("objectKey"));
  await request(`files/search?kind=bad`, "GET", undefined, cookie, 400);
  await request(`files/search?page=0`, "GET", undefined, cookie, 400);
  await request(
    `files/search?q=${"x".repeat(201)}`,
    "GET",
    undefined,
    cookie,
    400,
  );

  await request(
    `templates/${template.id}`,
    "PATCH",
    { fileName: `${prefix}-新模板.txt`, version: 1 },
    editor.cookie,
    403,
  );
  await request(
    `templates/${template.id}`,
    "PATCH",
    { fileName: `${prefix}.pdf`, version: 1 },
    cookie,
    400,
  );
  await request(
    `templates/${template.id}`,
    "PATCH",
    { fileName: "../bad.txt", version: 1 },
    cookie,
    400,
  );
  await request(`templates/${template.id}`, "PATCH", {
    fileName: `${prefix}-新模板.txt`,
    version: 1,
  });
  assert.equal((await search(`${prefix}-新模板`)).items[0].id, template.id);
  await request(
    `templates/${template.id}`,
    "PATCH",
    { fileName: `${prefix}-旧修改.txt`, version: 1 },
    cookie,
    409,
  );
  await request(
    `templates/${template.id}`,
    "DELETE",
    { version: 2 },
    viewer.cookie,
    403,
  );
  await request(
    `templates/${template.id}`,
    "DELETE",
    { version: 1 },
    cookie,
    409,
  );
  await request(`templates/${template.id}`, "DELETE", { version: 2 });
  assert.equal((await search(`${prefix}-新模板`)).total, 0);
  await download(`templates/${template.id}`, empty.cookie, 404);
  await download(`templates/${template.id}?preview=1`, cookie, 404);
  await request(
    `templates/${template.id}/metadata`,
    "GET",
    undefined,
    cookie,
    404,
  );
  await upload(
    "templates",
    {},
    cookie,
    `${prefix}-模板.txt`,
    "template bytes",
    key,
    409,
  );

  // A contract move changes both search and download permissions immediately.
  await request(`contracts/${contract.id}`, "PATCH", {
    ...contract,
    projectId: hidden.id,
  });
  assert(
    !(await search(prefix, "all", viewer.cookie)).items.some(
      (r) => r.id === attachment.id || r.id === contract.id,
    ),
  );
  await download(`files/${attachment.id}`, viewer.cookie, 404);
  const current = (await request<MemberView[]>("members")).find(
    (m) => m.id === viewer.member.id,
  )!;
  await request(`members/${current.id}`, "PATCH", {
    ...current,
    projectIds: [],
  });
  assert(
    (await search(prefix, "all", viewer.cookie)).items.every(
      (r) => r.kind === "template",
    ),
  );
  await download(`files/${material.id}`, viewer.cookie, 404);
  const revoked = (await request<MemberView[]>("members")).find(
    (m) => m.id === viewer.member.id,
  )!;
  await request(`members/${revoked.id}`, "PATCH", {
    ...revoked,
    status: "disabled",
  });
  await request("files/search", "GET", undefined, viewer.cookie, 401);
  await download(`templates/${pdf.id}`, viewer.cookie, 401);

  for (let i = 0; i < 28; i++)
    await upload("templates", {}, cookie, `${prefix}-分页-${i}.txt`);
  const first = await search(`${prefix}-分页`, "template"),
    secondPage = await search(`${prefix}-分页`, "template", cookie, 2),
    beyond = await search(`${prefix}-分页`, "template", cookie, 3);
  assert.equal(first.total, 28);
  assert.equal(first.items.length, 25);
  assert.equal(secondPage.items.length, 3);
  assert.equal(beyond.items.length, 0);
  assert.equal(beyond.total, 28);
  assert.equal(
    new Set([...first.items, ...secondPage.items].map((r) => r.id)).size,
    28,
  );
  assert.equal((await search("", "template", empty.cookie)).pageSize, 25);
  const audit =
    await db`select action from audit_logs where entity_id=${template.id}`;
  assert.deepEqual(
    new Set(audit.map((a) => a.action)),
    new Set(["上传公共模板", "重命名公共模板", "下架公共模板"]),
  );
  console.log(
    `PASS: 文件中心 ${checks} 项 HTTP 检查；简介、政策子类别、跨客户搜索、权限、模板幂等/下架和分页均通过。`,
  );
} finally {
  for (const key of objectKeys)
    await storage
      .send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
      .catch(() => {});
  storage.destroy();
  await db.begin(async (tx) => {
    if (templates.length)
      await tx`delete from template_files where id in ${tx(templates)}`;
    if (companies.length) {
      const projects =
        await tx`select id from projects where company_id in ${tx(companies)}`;
      const pids = projects.map((p) => p.id);
      await tx`delete from attachments where company_id in ${tx(companies)}`;
      await tx`delete from contracts where company_id in ${tx(companies)}`;
      if (pids.length)
        await tx`delete from progress_logs where project_id in ${tx(pids)}`;
      await tx`delete from projects where company_id in ${tx(companies)}`;
      await tx`delete from companies where id in ${tx(companies)}`;
    }
    if (entities.length)
      await tx`delete from audit_logs where entity_id in ${tx(entities)}`;
    if (members.length) {
      await tx`delete from audit_logs where actor_id in ${tx(members)} or entity_id in ${tx(members)}`;
      await tx`delete from members where id in ${tx(members)}`;
    }
    if (subId) {
      await tx`delete from policy_subcategory_options where id=${subId}`;
      await tx`delete from audit_logs where entity_type='business_dictionary' and metadata->>'key'=${subId}`;
    }
  });
  if (cookie) await request("auth/logout", "POST").catch(() => {});
  await db.end();
}

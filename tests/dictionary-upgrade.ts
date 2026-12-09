import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { getEnv } from "../src/lib/env";

// A disposable database proves an upgrade with existing business data, rather
// than merely checking that a fresh empty database can run the new migration.
export async function verifyDictionaryUpgrade() {
  const env = getEnv();
  const name = `ouyi_dictionary_upgrade_${crypto.randomUUID().replaceAll("-", "")}`;
  const admin = postgres(env.databaseUrl, { max: 1, onnotice: () => {} });
  const url = new URL(env.databaseUrl);
  url.pathname = "/" + name;
  const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
  const folder = await mkdtemp(join(tmpdir(), "ouyi-dictionary-migration-"));
  let created = false;
  try {
    await admin`create database ${admin(name)}`;
    created = true;
    const source = resolve("drizzle");
    const journal = JSON.parse(
      await readFile(join(source, "meta/_journal.json"), "utf8"),
    );
    journal.entries = journal.entries.filter((e: { idx: number }) => e.idx < 3);
    await mkdir(join(folder, "meta"));
    await writeFile(
      join(folder, "meta/_journal.json"),
      JSON.stringify(journal),
    );
    for (const entry of journal.entries)
      await copyFile(
        join(source, entry.tag + ".sql"),
        join(folder, entry.tag + ".sql"),
      );
    await migrate(drizzle(client), { migrationsFolder: folder });
    const [member] =
      await client`insert into members (email,name) values ('migration@example.invalid','迁移验证') returning id`;
    const [company] =
      await client`insert into companies (name,track,service_level) values ('已有客户','materials_energy',3) returning id`;
    const [project] =
      await client`insert into projects (company_id,name,category,status) values (${company.id},'已有项目','market','paused') returning id`;
    const [log] =
      await client`insert into progress_logs (project_id,author_id,content) values (${project.id},${member.id},'原始历史') returning id`;
    // Assignment upgrade must not guess duplicate names or create new access.
    const [owner] =
      await client`insert into members (email,name,role,status) values ('owner@example.invalid','唯一负责人','editor','active') returning id`;
    const [adminOwner] =
      await client`insert into members (email,name,role,status) values ('admin@example.invalid','唯一管理员','admin','active') returning id`;
    await client`insert into members (email,name,role,status) values ('dup1@example.invalid','同名成员','admin','active'), ('dup2@example.invalid','同名成员','admin','active'), ('disabled@example.invalid','停用成员','editor','disabled')`;
    const owners: Record<string, string | null> = {};
    for (const name of [
      "唯一负责人",
      "唯一管理员",
      "同名成员",
      "停用成员",
      "外部姓名",
      "无授权",
    ]) {
      const [p] =
        await client`insert into projects (company_id,name,owner_name) values (${company.id},${name},${name === "无授权" ? "唯一负责人" : name}) returning id`;
      owners[p.id] =
        name === "唯一负责人"
          ? owner.id
          : name === "唯一管理员"
            ? adminOwner.id
            : null;
      if (name === "唯一负责人")
        await client`insert into project_grants (member_id,project_id,granted_by) values (${owner.id},${p.id},${adminOwner.id})`;
    }
    await migrate(drizzle(client), { migrationsFolder: source });
    const [legacyLog] =
      await client`select status_id,status_name,record_kind,contract_change from progress_logs where id=${log.id}`;
    assert.deepEqual(
      { ...legacyLog },
      {
        status_id: null,
        status_name: null,
        record_kind: "progress",
        contract_change: null,
      },
      "旧历史不应臆造当时的状态或财务快照",
    );
    const upgraded =
      await client`select id, owner_member_id, owner_name from projects where id in ${client(Object.keys(owners))}`;
    for (const p of upgraded)
      assert.equal(p.owner_member_id, owners[p.id], p.owner_name);
    const [grants] =
      await client`select count(*)::int as count from project_grants`;
    assert.equal(grants.count, 1, "姓名迁移不扩大权限");
    const [projectFields] =
      await client`select description, policy_subcategory_id from projects where id=${project.id}`;
    assert.deepEqual(
      { ...projectFields },
      { description: "", policy_subcategory_id: null },
    );
    assert.equal(
      (await client`select id from policy_subcategory_options`).length,
      2,
    );

    const [row] =
      await client`select c.id as company_id,c.track,c.service_level,p.id as project_id,p.category,p.status,
      t.name as track_name,l.name as level_name,s.closed,l.priority,log.content
      from companies c join projects p on p.company_id=c.id
      join track_options t on t.id=c.track join level_options l on l.id=c.service_level
      join status_options s on s.id=p.status join progress_logs log on log.project_id=p.id where log.id=${log.id}`;
    assert.deepEqual(
      { ...row },
      {
        company_id: company.id,
        track: "materials_energy",
        service_level: 3,
        project_id: project.id,
        category: "market",
        status: "paused",
        track_name: "生材能源",
        level_name: "三星级",
        closed: false,
        priority: 1,
        content: "原始历史",
      },
    );
    await migrate(drizzle(client), { migrationsFolder: source });
    const [count] =
      await client`select count(*)::int as count from drizzle.__drizzle_migrations`;
    assert.equal(
      count.count,
      JSON.parse(await readFile(join(source, "meta/_journal.json"), "utf8"))
        .entries.length,
    );
    await client`update track_options set name='已改名赛道' where id='materials_energy'`;
    const [association] =
      await client`select track from companies where id=${company.id}`;
    assert.equal(association.track, "materials_energy");
    console.log(
      "PASS: 含已有客户、项目与历史记录的增量升级，保留 ID / 等级 / 状态 / 历史，重复迁移与改名关联均通过。",
    );
  } finally {
    await client.end();
    if (created) await admin`drop database ${admin(name)}`;
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
}

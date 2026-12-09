import { sql } from "drizzle-orm";
import type { Executor } from "../db/connection";
import { authenticated, audit, requireAdmin } from "./context";
import { AppError, conflict } from "./errors";
import { dictionarySchema, versionSchema } from "../features/shared/validation";
import {
  dictionaryKinds,
  type Dictionaries,
  type DictionaryEntry,
  type DictionaryKind,
} from "../features/shared/catalog";

const tables: Record<DictionaryKind, string> = {
  tracks: "track_options",
  categories: "category_options",
  policySubcategories: "policy_subcategory_options",
  levels: "level_options",
  statuses: "status_options",
};
export function parseDictionaryKind(value: string): DictionaryKind {
  if (!Object.hasOwn(tables, value)) throw new AppError(404, "业务字典不存在");
  return value as DictionaryKind;
}
export async function loadDictionaries(
  db: Executor,
  lock = false,
): Promise<Dictionaries> {
  const result = {} as Dictionaries;
  for (const kind of Object.keys(tables) as DictionaryKind[]) {
    const rows = await db.execute(sql`select id::text as id, name, description,
      sort_order as "sortOrder", enabled, closed, priority, version
      from ${sql.identifier(tables[kind])} order by sort_order, id ${lock ? sql`for share` : sql``}`);
    result[kind] = [...rows] as DictionaryEntry[];
  }
  return result;
}
// Disabled values can be retained on existing records, but never newly assigned.
export function requireDictionaryValue(
  dictionaries: Dictionaries,
  kind: DictionaryKind,
  value: string | number,
  previous?: string | number,
) {
  const item = dictionaries[kind].find((d) => d.id === String(value));
  if (!item || (!item.enabled && String(previous) !== item.id))
    throw new AppError(
      400,
      `${dictionaryKinds[kind]}选项不存在或已停用，请刷新后重新选择`,
    );
}
export async function saveDictionary(
  token: string | undefined,
  rawKind: string,
  input: unknown,
  id?: string,
) {
  return authenticated(token, async (db, member) => {
    requireAdmin(member);
    const kind = parseDictionaryKind(rawKind);
    const d = dictionarySchema.parse(input);
    // Serialize additions and last-enabled checks, including concurrent admins.
    await db.execute(sql`select pg_advisory_xact_lock(1869969769, 3)`);
    const dictionaries = await loadDictionaries(db);
    const rows = dictionaries[kind],
      old = rows.find((r) => r.id === id);
    if (id && !old) throw new AppError(404, "字典项不存在");
    if (
      rows.some(
        (r) =>
          r.id !== id &&
          r.name.toLocaleLowerCase() === d.name.toLocaleLowerCase(),
      )
    )
      throw new AppError(400, "同一字典内的名称不能重复");
    if (!d.enabled && !rows.some((r) => r.id !== id && r.enabled))
      throw new AppError(400, "每类字典至少保留一个启用选项");
    if (
      kind === "statuses" &&
      (!d.enabled || d.closed) &&
      !rows.some((r) => r.id !== id && r.enabled && !r.closed)
    )
      throw new AppError(400, "至少保留一个启用的未结束项目状态");
    const key =
      id ||
      (kind === "levels"
        ? String(Math.max(-1, ...rows.map((r) => Number(r.id))) + 1)
        : crypto.randomUUID());
    const dbKey = kind === "levels" ? Number(key) : key;
    const table = sql.identifier(tables[kind]);
    const closed = kind === "statuses" && d.closed;
    const priority = kind === "levels" ? d.priority : 0;
    if (id) {
      const { version } = versionSchema.parse(input);
      const updated =
        await db.execute(sql`update ${table} set name=${d.name}, description=${d.description},
        sort_order=${d.sortOrder}, enabled=${d.enabled}, closed=${closed}, priority=${priority}, version=version+1
        where id=${dbKey} and version=${version} returning id`);
      if (!updated.length) throw conflict();
    } else {
      await db.execute(sql`insert into ${table} (id,name,description,sort_order,enabled,closed,priority)
        values (${dbKey},${d.name},${d.description},${d.sortOrder},${d.enabled},${closed},${priority})`);
    }
    // Dictionary keys can be text/numeric; audit entity_id is a UUID column.
    await audit(
      db,
      member,
      `${id ? "修改" : "新增"}${dictionaryKinds[kind]}`,
      "business_dictionary",
      undefined,
      { kind, key, before: old || null, after: { ...d, closed, priority } },
    );
    return { id: key };
  });
}

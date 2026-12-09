"use client";
import { useState } from "react";
import {
  dictionaryKinds,
  type Dictionaries,
  type DictionaryEntry,
  type DictionaryKind,
} from "@/features/shared/catalog";
import { SaveForm } from "./forms";
import { api } from "./client";

export function DictionaryPanel({
  dictionaries,
  refresh,
}: {
  dictionaries: Dictionaries;
  refresh: () => Promise<void>;
}) {
  const [kind, setKind] = useState<DictionaryKind>("tracks"),
    [edit, setEdit] = useState<{
      kind: DictionaryKind;
      item?: DictionaryEntry;
    } | null>(null),
    [saved, setSaved] = useState(false);
  const rows = dictionaries[kind];
  return (
    <>
      <p className="hint">
        分类与等级由管理员统一维护。改名会同步到档案、筛选和导出；停用后历史记录仍保留，新记录不能再选。等级优先级数字越大越优先，最高优先级用于首页统计。
      </p>
      {saved && (
        <p className="notice" role="status">
          业务字典已保存
        </p>
      )}
      <section className="panel">
        <div className="panel-heading">
          <h2>业务字典</h2>
          <button
            className="btn primary"
            onClick={() => {
              setSaved(false);
              setEdit({ kind });
            }}
          >
            新增{dictionaryKinds[kind]}
          </button>
        </div>
        <div className="tabs" role="tablist" aria-label="字典类别">
          {(Object.keys(dictionaryKinds) as DictionaryKind[]).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={kind === k}
              className={kind === k ? "active" : ""}
              onClick={() => setKind(k)}
            >
              {dictionaryKinds[k]}
            </button>
          ))}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>名称</th>
                <th>说明</th>
                <th>排序</th>
                {kind === "levels" && <th>优先级</th>}
                {kind === "statuses" && <th>业务含义</th>}
                <th>使用状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{d.description || "—"}</td>
                  <td>{d.sortOrder}</td>
                  {kind === "levels" && (
                    <td>
                      {d.priority}
                      {d.priority === 0 ? "（普通）" : ""}
                    </td>
                  )}
                  {kind === "statuses" && (
                    <td>
                      {d.closed
                        ? "已结束 · 不再跟进"
                        : "未结束 · 纳入待办和提醒"}
                    </td>
                  )}
                  <td>
                    <span className="tag">{d.enabled ? "启用" : "已停用"}</span>
                  </td>
                  <td>
                    <button
                      className="text-button plain"
                      onClick={() => {
                        setSaved(false);
                        setEdit({ kind, item: d });
                      }}
                    >
                      编辑
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {edit && (
        <SaveForm
          key={`${edit.kind}-${edit.item?.id || "new"}`}
          title={`${edit.item ? "编辑" : "新增"}${dictionaryKinds[edit.kind]}`}
          initial={
            edit.item
              ? { ...edit.item }
              : {
                  enabled: true,
                  sortOrder:
                    Math.max(
                      -10,
                      ...dictionaries[edit.kind].map((d) => d.sortOrder),
                    ) + 10,
                  priority: 0,
                  closed: false,
                }
          }
          fields={[
            { name: "name", label: "名称", required: true, max: 100 },
            { name: "description", label: "说明", type: "textarea", max: 1000 },
            {
              name: "sortOrder",
              label: "排序（数字越小越靠前）",
              type: "number",
              min: 0,
              step: "1",
              required: true,
            },
            { name: "enabled", label: "启用此选项", type: "checkbox" },
            ...(edit.kind === "levels"
              ? [
                  {
                    name: "priority",
                    label: "优先级（越大越优先，0 为普通）",
                    type: "number" as const,
                    min: 0,
                    step: "1",
                    required: true,
                  },
                ]
              : []),
            ...(edit.kind === "statuses"
              ? [
                  {
                    name: "closed",
                    label: "此状态代表项目已结束",
                    type: "checkbox" as const,
                    hint: "勾选后，使用此状态的所有项目退出未完成待办和自动提醒；取消勾选则重新纳入。停用选项本身不代表项目结束。",
                  },
                ]
              : []),
          ]}
          close={() => setEdit(null)}
          save={async (f, version) => {
            await api(
              `dictionaries/${edit.kind}${edit.item ? `/${edit.item.id}` : ""}`,
              {
                method: edit.item ? "PATCH" : "POST",
                body: JSON.stringify({
                  name: f.get("name"),
                  description: f.get("description"),
                  sortOrder: Number(f.get("sortOrder")),
                  enabled: f.has("enabled"),
                  priority: Number(f.get("priority") || 0),
                  closed: f.has("closed"),
                  version,
                }),
              },
            );
          }}
          latest={
            edit.item
              ? async () => {
                  const current = await api<Dictionaries>("dictionaries");
                  const latest = current[edit.kind].find(
                    (d) => d.id === edit.item!.id,
                  );
                  if (!latest) throw new Error("字典项不存在");
                  return { ...latest };
                }
              : undefined
          }
          onSaved={async () => {
            await refresh();
            setSaved(true);
          }}
        />
      )}
    </>
  );
}

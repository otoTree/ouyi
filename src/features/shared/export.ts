import type { Company } from "./types";
import { catalogView, defaultDictionaries, type Dictionaries } from "./catalog";
export type Filters = {
  q: string;
  track: string;
  level: string;
  category: string;
  policySubcategoryId: string;
  status: string;
};
export const emptyFilters: Filters = {
  q: "",
  track: "",
  level: "",
  category: "",
  policySubcategoryId: "",
  status: "",
};
export function filterCompanies(
  all: Company[],
  f: Filters,
  dictionaries: Dictionaries = defaultDictionaries,
) {
  const { isOpen } = catalogView(dictionaries);
  return all
    .filter(
      (c) =>
        (!f.q || c.name.toLowerCase().includes(f.q.trim().toLowerCase())) &&
        (!f.track || c.track === f.track) &&
        (!f.level || String(c.serviceLevel) === f.level),
    )
    .map((c) => ({
      ...c,
      projects: c.projects.filter(
        (p) =>
          (!f.category || p.category === f.category) &&
          (!f.policySubcategoryId ||
            (p.category === "policy" &&
              p.policySubcategoryId === f.policySubcategoryId)) &&
          (!f.status ||
            (f.status === "open" ? isOpen(p.status) : p.status === f.status)),
      ),
    }))
    .filter(
      (c) =>
        (!f.category && !f.policySubcategoryId && !f.status) ||
        c.projects.length,
    );
}
export function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text))
    text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function exportCsv(
  all: Company[],
  kind: string,
  f: Filters,
  scope: string,
  dictionaries: Dictionaries = defaultDictionaries,
) {
  const {
    tracks,
    categoryLabel,
    statuses,
    levels,
    isOpen,
    isPriority,
    priorityLabel,
  } = catalogView(dictionaries);
  const rows: unknown[][] = [],
    filtered = filterCompanies(all, f, dictionaries);
  if (kind === "summary") {
    rows.push([
      "统计范围",
      "赛道",
      "公司/团队数",
      `${priorityLabel}公司数`,
      "项目数",
      "未完成项目数",
    ]);
    for (const key of [...Object.keys(tracks), "total"]) {
      const cs = key === "total" ? all : all.filter((c) => c.track === key);
      rows.push([
        scope,
        key === "total" ? "合计" : tracks[key as keyof typeof tracks],
        cs.length,
        cs.filter((c) => isPriority(c.serviceLevel)).length,
        cs.flatMap((c) => c.projects).length,
        cs.flatMap((c) => c.projects).filter((p) => isOpen(p.status)).length,
      ]);
    }
  } else if (kind === "companies") {
    rows.push([
      "统计范围",
      "公司/团队",
      "主体类型",
      "赛道",
      "公司服务等级",
      "符合筛选项目数",
      "未完成项目数",
      "联系人",
      "联系方式",
    ]);
    for (const c of filtered)
      rows.push([
        scope,
        c.name,
        c.entityType === "team" ? "团队" : "公司",
        tracks[c.track],
        levels[c.serviceLevel as keyof typeof levels],
        c.projects.length,
        c.projects.filter((p) => isOpen(p.status)).length,
        c.contact,
        c.phone,
      ]);
  } else {
    rows.push([
      "统计范围",
      "公司/团队",
      "赛道",
      "公司服务等级",
      "项目名称",
      "项目简介",
      "服务品类",
      "项目状态",
      "跟进人",
      "下次跟进",
      "当前情况",
      "下一步行动",
    ]);
    for (const c of filtered)
      for (const p of c.projects)
        rows.push([
          scope,
          c.name,
          tracks[c.track],
          levels[c.serviceLevel as keyof typeof levels],
          p.name,
          p.description || "",
          categoryLabel(p),
          statuses[p.status],
          p.ownerName,
          p.nextFollowUp,
          p.latestProgress,
          p.nextAction,
        ]);
  }
  return "\ufeff" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

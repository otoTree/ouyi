export const tracks = {
  commercial_space: "商业航天",
  ai: "人工智能",
  materials_energy: "生材能源",
  unclassified: "待分类",
} as const;
export const categories = {
  financing: "投融资对接",
  policy: "政策服务",
  market: "市场资源对接",
  other: "其他咨询",
} as const;
export const policySubcategories = {
  innovation: "创新创业",
  leading_talent: "领军人才",
} as const;
export const statuses = {
  not_started: "未开始",
  in_progress: "跟进中",
  awaiting_feedback: "等待反馈",
  paused: "暂缓",
  completed: "已完成",
  ended: "已结束",
} as const;
export const contractStates = {
  draft: "草稿",
  negotiating: "条款沟通中",
  pending_confirmation: "待确认",
  pending_signature: "待签署",
  signed: "已签署",
} as const;
export const fees = {
  fixed: "固定服务费",
  installments: "分期服务费",
  success_untriggered: "成功服务费（未触发）",
  success_triggered: "成功服务费（已触发）",
} as const;
export const roles = {
  admin: "全权管理员",
  editor: "项目负责人",
  viewer: "项目只读成员",
} as const;
export const levels = {
  0: "未定级",
  1: "一星级（最高）",
  2: "二星级",
  3: "三星级",
} as const;
export type Track = string;
export type Category = string;
export type Status = string;
export const dictionaryKinds = {
  tracks: "客户赛道",
  categories: "服务类别",
  policySubcategories: "政策子类别",
  levels: "客户等级",
  statuses: "项目状态",
} as const;
export type DictionaryKind = keyof typeof dictionaryKinds;
export type DictionaryEntry = {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
  closed: boolean;
  priority: number;
  version: number;
};
export type Dictionaries = Record<DictionaryKind, DictionaryEntry[]>;
// Seed values are also used by isolated unit tests; live app reads PostgreSQL.
export const defaultDictionaries: Dictionaries = Object.fromEntries(
  Object.entries({
    tracks,
    categories,
    levels,
    statuses,
    policySubcategories,
  }).map(([kind, labels]) => [
    kind,
    Object.entries(labels).map(([id, name], i) => ({
      id,
      name,
      description: "",
      sortOrder: i * 10,
      enabled: true,
      closed: kind === "statuses" && ["completed", "ended"].includes(id),
      priority: kind === "levels" && id !== "0" ? 4 - Number(id) : 0,
      version: 1,
    })),
  ]),
) as Dictionaries;
export function dictionaryLabels(
  items: DictionaryEntry[],
  current?: string | number,
) {
  return Object.fromEntries(
    items
      .filter((d) => d.enabled || d.id === String(current))
      .map((d) => [d.id, d.name + (d.enabled ? "" : "（已停用）")]),
  );
}
export function catalogView(dictionaries: Dictionaries) {
  const labels = (kind: DictionaryKind) =>
    Object.fromEntries(dictionaries[kind].map((d) => [d.id, d.name]));
  const highest = Math.max(0, ...dictionaries.levels.map((d) => d.priority));
  const categoryLabels = labels("categories");
  return {
    tracks: labels("tracks"),
    categories: categoryLabels,
    policySubcategories: labels("policySubcategories"),
    categoryLabel: (project: {
      category: string;
      policySubcategoryId?: string | null;
    }) => {
      const main = categoryLabels[project.category] || project.category;
      const sub = dictionaries.policySubcategories.find(
        (d) => d.id === project.policySubcategoryId,
      );
      return project.category === "policy" && sub
        ? `${main}·${sub.name}`
        : main;
    },
    levels: labels("levels"),
    statuses: labels("statuses"),
    isOpen: (status: string) => isOpen(status, dictionaries),
    isPriority: (level: number) =>
      highest > 0 &&
      dictionaries.levels.some(
        (d) => d.id === String(level) && d.priority === highest,
      ),
    priorityLabel:
      highest > 0
        ? dictionaries.levels
            .filter((d) => d.priority === highest)
            .map((d) => d.name)
            .join(" / ")
        : "优先客户",
  };
}
export const isOpen = (
  status: string,
  dictionaries: Dictionaries = defaultDictionaries,
) => dictionaries.statuses.some((d) => d.id === status && !d.closed);
export const todayShanghai = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export function followUpLimit(now = new Date()) {
  const date = new Date(`${todayShanghai(now)}T12:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() + 6);
  return todayShanghai(date);
}
export { currency, pendingAmount, sumMoney } from "./money";

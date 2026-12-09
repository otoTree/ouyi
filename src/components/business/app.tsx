"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  FolderKanban,
  ListTodo,
  Wallet,
  ArrowUpRight,
  Plus,
  Search,
  Download,
  RefreshCw,
  Star,
} from "lucide-react";
import { WorkspaceShell } from "@/components/workspace-shell";
import type {
  WorkspaceData,
  Contract,
  MemberView,
  Reminder,
  ProgressContractChange,
} from "@/features/shared/types";
import {
  catalogView,
  roles,
  contractStates,
  fees,
  currency,
  sumMoney,
  pendingAmount,
  followUpLimit,
  todayShanghai,
} from "@/features/shared/catalog";
import {
  filterCompanies,
  emptyFilters,
  type Filters,
} from "@/features/shared/export";
import { Editor, type Edit } from "./forms";
import { FilesPanel } from "./files";
import { FileCenter } from "./file-center";
import { SettingsPanel, PreferencesPanel } from "./settings";
import { api, dateTime, errorText } from "./client";

const names: Record<string, string> = {
  dashboard: "工作台概览",
  companies: "客户档案",
  todos: "待办与提醒",
  finance: "财务情况",
  files: "文件中心",
  members: "成员与权限",
  settings: "系统设置",
  detail: "客户档案",
};
type Audit = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: string | null;
  createdAt: string;
};
export function BusinessApp({
  module,
  companyId,
}: {
  module: string;
  companyId?: string;
}) {
  const [data, setData] = useState<WorkspaceData | null>(null),
    [members, setMembers] = useState<MemberView[]>([]),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [edit, setEdit] = useState<Edit | null>(null),
    [filters, setFilters] = useState<Filters>({ ...emptyFilters }),
    [tab, setTab] = useState(
      module === "todos"
        ? typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).get("tab") === "reminders"
          ? "reminders"
          : "all"
        : "projects",
    ),
    [notices, setNotices] = useState<Reminder[]>([]),
    [audits, setAudits] = useState<Audit[]>([]),
    [attachmentContract, setAttachmentContract] = useState<Contract | null>(
      null,
    ),
    [page, setPage] = useState(1),
    [projectPage, setProjectPage] = useState(1),
    [targetContractId, setTargetContractId] = useState(""),
    [working, setWorking] = useState(false);
  const alive = useRef(true),
    seq = useRef(0),
    anchoredContract = useRef("");
  const closeEdit = useCallback(() => setEdit(null), []);
  const refresh = useCallback(async () => {
    const request = ++seq.current;
    try {
      const next = await api<WorkspaceData>("workspace");
      const list =
        next.me.role === "admin" ? await api<MemberView[]>("members") : [];
      if (!alive.current || request !== seq.current) return;
      setData(next);
      setMembers(list);
      setError("");
      setEdit((old) => {
        if (!old) return null;
        if (
          next.me.role === "viewer" ||
          (["company", "classification", "member"].includes(old.kind) &&
            next.me.role !== "admin")
        )
          return null;
        if (
          old.project &&
          !next.companies.some((c) =>
            c.projects.some((p) => p.id === old.project!.id),
          )
        )
          return null;
        if (
          old.contract &&
          !next.companies.some((c) =>
            c.contracts.some((k) => k.id === old.contract!.id),
          )
        )
          return null;
        return old;
      });
      setAttachmentContract((old) =>
        old &&
        next.companies.some((c) => c.contracts.some((k) => k.id === old.id))
          ? next.companies
              .flatMap((c) => c.contracts)
              .find((k) => k.id === old.id)!
          : null,
      );
    } catch (e) {
      if (alive.current && request === seq.current) {
        setData(null);
        setMembers([]);
        setEdit(null);
        setAttachmentContract(null);
        setNotices([]);
        setAudits([]);
        setError(errorText(e));
      }
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    const initial = setTimeout(() => {
      const query = new URLSearchParams(window.location.search);
      setFilters((f) => {
        const next = { ...f };
        for (const key of Object.keys(emptyFilters) as (keyof Filters)[]) {
          const value = query.get(key);
          if (value) next[key] = value;
        }
        return next;
      });
      if (module === "detail" && query.get("tab") === "finance")
        setTab("finance");
      const contractFragment = window.location.hash.slice(1);
      if (
        module === "detail" &&
        /^contract-[a-f0-9-]{36}$/.test(contractFragment)
      )
        setTargetContractId(contractFragment.slice("contract-".length));
      void refresh();
    }, 0);
    const poll = setInterval(refresh, 30000);
    const focus = () => {
      void refresh();
    };
    const pageshow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("focus", focus);
    window.addEventListener("pageshow", pageshow);
    return () => {
      alive.current = false;
      clearTimeout(initial);
      clearInterval(poll);
      window.removeEventListener("focus", focus);
      window.removeEventListener("pageshow", pageshow);
    };
  }, [refresh, module]);
  useEffect(() => {
    if (module !== "detail" || tab !== "finance" || !data) return;
    if (!targetContractId) return;
    const target = `contract-${targetContractId}`;
    if (anchoredContract.current === target) return;
    const element = document.getElementById(target);
    if (element) {
      element.scrollIntoView({ block: "center" });
      anchoredContract.current = target;
    }
  }, [module, tab, data, targetContractId]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (!data) return;
      try {
        if (module === "todos") {
          const n = await api<Reminder[]>("notifications");
          if (live) setNotices(n);
        }
        if (module === "members" && data.me.role === "admin") {
          const a = await api<Audit[]>("audits");
          if (live) setAudits(a);
        }
      } catch (e) {
        if (live) {
          setNotices([]);
          setAudits([]);
          setMessage(errorText(e));
        }
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [data, module]);
  function updateFilter(key: keyof Filters, value: string) {
    setFilters((f) => ({
      ...f,
      [key]: value,
      ...(key === "category" && value !== "policy"
        ? { policySubcategoryId: "" }
        : {}),
    }));
    setPage(1);
    setProjectPage(1);
  }
  async function action(fn: () => Promise<void>) {
    setWorking(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setWorking(false);
    }
  }
  if (!data)
    return (
      <WorkspaceShell>
        <div className="page-heading">
          <div>
            <p className="eyebrow">OUYI · TEAM WORKSPACE</p>
            <h1>{names[module]}</h1>
          </div>
        </div>
        {error ? (
          <div className="panel">
            <p className="error" role="alert">
              {error}
            </p>
            <button className="btn" onClick={refresh}>
              重新加载
            </button>
          </div>
        ) : (
          <div className="panel loading" role="status">
            正在加载工作空间…
          </div>
        )}
      </WorkspaceShell>
    );
  const admin = data.me.role === "admin",
    writable = data.me.role !== "viewer";
  const {
    tracks,
    categories,
    categoryLabel,
    policySubcategories,
    statuses,
    levels,
    isOpen,
    isPriority,
    priorityLabel,
  } = catalogView(data.dictionaries);
  const all = data.companies,
    visible = filterCompanies(all, filters, data.dictionaries),
    company = all.find((c) => c.id === companyId);
  const allProjects = all.flatMap((c) => c.projects),
    allContracts = all.flatMap((c) => c.contracts),
    open = allProjects.filter((p) => isOpen(p.status));
  const exportLink = (kind: string) =>
    `/api/export?${new URLSearchParams({ kind, ...filters })}`;
  const projectRows = visible
    .flatMap((c) => c.projects.map((p) => ({ company: c, project: p })))
    .filter(
      ({ project: p }) =>
        module !== "todos" ||
        (isOpen(p.status) &&
          (tab !== "upcoming" ||
            Boolean(p.nextFollowUp && p.nextFollowUp <= followUpLimit()))),
    )
    .sort((a, b) =>
      (a.project.nextFollowUp || "9999").localeCompare(
        b.project.nextFollowUp || "9999",
      ),
    );
  const contractRows = visible.flatMap((c) =>
    c.contracts
      .filter(
        (k) =>
          (!filters.category &&
            !filters.policySubcategoryId &&
            !filters.status) ||
          c.projects.some((p) => p.id === k.projectId),
      )
      .map((k) => ({ company: c, contract: k })),
  );
  function projectTable(rows: typeof projectRows, paginate = true) {
    const currentPage = module === "companies" ? projectPage : page;
    const setCurrentPage = module === "companies" ? setProjectPage : setPage;
    const current = paginate
      ? rows.slice((currentPage - 1) * 25, currentPage * 25)
      : rows;
    return (
      <>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>客户 / 项目</th>
                <th>品类 / 状态</th>
                <th>当前情况 / 下一步</th>
                <th>跟进人</th>
                <th>下次跟进</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {current.map(({ company: c, project: p }) => (
                <tr key={p.id}>
                  <td>
                    <Link
                      className="company-link"
                      href={`/workspace/companies/${c.id}`}
                    >
                      {c.name}
                    </Link>
                    <strong>{p.name}</strong>
                    {p.description ? (
                      <details className="project-description">
                        <summary>
                          {p.description.length > 60
                            ? `${p.description.slice(0, 60)}…`
                            : p.description}
                        </summary>
                        <p className="pre-line">{p.description}</p>
                      </details>
                    ) : (
                      <small>暂无简介</small>
                    )}
                    <small>
                      {tracks[c.track]} ·{" "}
                      {levels[c.serviceLevel as keyof typeof levels]}
                    </small>
                  </td>
                  <td>
                    {categoryLabel(p)}
                    <br />
                    <Status
                      value={p.status}
                      label={statuses[p.status]}
                      closed={!isOpen(p.status)}
                    />
                  </td>
                  <td className="progress-cell">
                    <p>{p.latestProgress || "暂无进展"}</p>
                    <small>下一步：{p.nextAction || "待填写"}</small>
                  </td>
                  <td>
                    {p.ownerName || "待指定"}
                    {!p.ownerAvailable && (
                      <small className="hint">
                        {p.ownerMemberId
                          ? "（需管理员重新指定）"
                          : "（待关联成员）"}
                      </small>
                    )}
                  </td>
                  <td
                    className={
                      p.nextFollowUp &&
                      p.nextFollowUp < todayShanghai() &&
                      isOpen(p.status)
                        ? "overdue"
                        : ""
                    }
                  >
                    {p.nextFollowUp || "未安排"}
                  </td>
                  <td>
                    <div className="row-actions">
                      {writable && (
                        <>
                          <button
                            onClick={() =>
                              setEdit({
                                kind: "progress",
                                company: c,
                                project: p,
                              })
                            }
                          >
                            记进展
                          </button>
                          <button
                            onClick={() =>
                              setEdit({
                                kind: "project",
                                company: c,
                                project: p,
                              })
                            }
                          >
                            编辑
                          </button>
                        </>
                      )}
                      <Link href={`/workspace/companies/${c.id}`}>详情</Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <Empty
              text="暂无符合条件的项目"
              detail={
                admin
                  ? "创建客户后，可以为同一客户添加多个独立项目。"
                  : "请联系管理员分配项目权限。"
              }
            />
          )}
        </div>
        {paginate && (
          <Pagination
            total={rows.length}
            page={currentPage}
            setPage={setCurrentPage}
          />
        )}
      </>
    );
  }
  function financeTable(rows: typeof contractRows) {
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>客户 / 合同</th>
              <th>关联项目</th>
              <th>合同 / 收费</th>
              <th>金额 / 待回款</th>
              <th>已收 / 已开票 / 支出</th>
              <th>约定回款日期</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ company: c, contract: k }) => (
              <tr
                key={k.id}
                id={`contract-${k.id}`}
                className={`contract-row${targetContractId === k.id ? " is-target" : ""}`}
              >
                <td>
                  <Link
                    className="company-link"
                    href={`/workspace/companies/${c.id}`}
                  >
                    {c.name}
                  </Link>
                  <strong>{k.name}</strong>
                  <small className="pre-line">{k.terms}</small>
                </td>
                <td>
                  {c.projects.find((p) => p.id === k.projectId)?.name ||
                    "公司级"}
                </td>
                <td>
                  <span className="tag">{contractStates[k.status]}</span>
                  <small>{fees[k.feeType]}</small>
                </td>
                <td>
                  {currency(k.amount)}
                  <small>待回款 {currency(pendingAmount(k))}</small>
                </td>
                <td>
                  {currency(k.received)}
                  <small>
                    开票 {currency(k.invoiced)}
                    <br />
                    支出 {currency(k.cost)}
                  </small>
                </td>
                <td>{k.paymentDue || "未安排"}</td>
                <td>
                  <div className="row-actions">
                    {writable && (
                      <button
                        onClick={() =>
                          setEdit({ kind: "contract", company: c, contract: k })
                        }
                      >
                        编辑
                      </button>
                    )}
                    <button onClick={() => setAttachmentContract(k)}>
                      {writable ? "上传 / 查看附件" : "查看合同附件"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <Empty
            text="暂无财务合同"
            detail="按合同记录确认情况、收费约定及累计收支。"
          />
        )}
      </div>
    );
  }
  const filtersBar = (
    <div className="filters">
      <div className="search">
        <Search size={16} />
        <input
          aria-label="搜索公司或团队名称"
          placeholder="搜索公司 / 团队名称"
          value={filters.q}
          onChange={(e) => updateFilter("q", e.target.value)}
        />
      </div>
      {(
        [
          ["track", "全部赛道", tracks],
          ["level", "全部等级", levels],
          ["category", "全部品类", categories],
          ["status", "全部状态", { open: "所有未完成", ...statuses }],
        ] as const
      ).map(([key, label, options]) => (
        <select
          key={key}
          aria-label={label}
          value={filters[key]}
          onChange={(e) => updateFilter(key, e.target.value)}
        >
          <option value="">{label}</option>
          {(key === "level"
            ? data.dictionaries.levels.map((d) => [d.id, d.name])
            : Object.entries(options)
          ).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ))}
      {(!filters.category || filters.category === "policy") && (
        <select
          aria-label="全部政策子类别"
          value={filters.policySubcategoryId}
          onChange={(e) => updateFilter("policySubcategoryId", e.target.value)}
        >
          <option value="">全部政策子类别</option>
          {Object.entries(policySubcategories).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      )}
      <button
        className="btn"
        onClick={() => {
          setFilters({ ...emptyFilters });
          setPage(1);
          setProjectPage(1);
        }}
      >
        重置
      </button>
    </div>
  );
  return (
    <WorkspaceShell me={data.me}>
      <div className="page-heading">
        <div>
          <p className="eyebrow">OUYI · TEAM WORKSPACE</p>
          <h1>
            {module === "detail" ? company?.name || "客户档案" : names[module]}
          </h1>
          <p className="page-description">
            {module === "detail"
              ? `${company ? tracks[company.track] : ""} · 客户资料、独立项目与协作记录`
              : module === "dashboard"
                ? `你好，${data.me.name}。一起把客户的下一步，推进一步。`
                : module === "companies"
                  ? "统一管理客户资料与咨询项目，持续记录进展和下一步。"
                  : "资料持续维护，每一次跟进都有迹可循。"}
          </p>
        </div>
        <div className="heading-actions">
          <button
            className="btn"
            disabled={working}
            onClick={() => action(refresh)}
          >
            <RefreshCw size={15} />
            刷新
          </button>
          {admin && module === "companies" && (
            <button
              className="btn primary"
              onClick={() => setEdit({ kind: "company" })}
            >
              <Plus size={16} />
              新建客户
            </button>
          )}
          {admin && module === "companies" && (
            <button
              className="btn"
              disabled={!all.length}
              onClick={() => setEdit({ kind: "project" })}
            >
              <Plus size={16} />
              新建项目
            </button>
          )}
          {admin && module === "members" && (
            <button
              className="btn primary"
              onClick={() => setEdit({ kind: "member" })}
            >
              <Plus size={16} />
              创建成员
            </button>
          )}
        </div>
      </div>
      <div className="scope-line">
        <span className="scope-dot" />
        统计范围：{data.scope}
        <span>日期统一采用北京时间 · 分类与等级由管理员配置</span>
      </div>
      {message && (
        <p className="notice" role="status">
          {message}
          <button className="plain" onClick={() => setMessage("")}>
            关闭
          </button>
        </p>
      )}
      {module === "dashboard" && (
        <>
          <div className="stats-grid">
            <Stat
              icon={<Building2 size={21} />}
              label="客户公司 / 团队"
              value={all.length}
              detail={`${all.filter((c) => isPriority(c.serviceLevel)).length} 家${priorityLabel}客户`}
            />
            <Stat
              icon={<FolderKanban size={21} />}
              label="独立项目"
              value={allProjects.length}
              detail={`${allProjects.filter((p) => !isOpen(p.status)).length} 个已完成 / 结束`}
            />
            <Stat
              icon={<ListTodo size={21} />}
              label="所有未完成"
              value={open.length}
              detail={`${open.filter((p) => p.nextFollowUp && p.nextFollowUp <= followUpLimit()).length} 个近期需跟进`}
            />
            <Stat
              icon={<Wallet size={21} />}
              label="合同待回款"
              value={currency(sumMoney(allContracts.map(pendingAmount)))}
              detail="已签署 · 已触发的应收余额"
            />
          </div>
          <div className="section-heading">
            <div>
              <h2>按赛道，看见客户全貌</h2>
              <p>公司主档案统一维护，旗下项目独立推进。</p>
            </div>
            <a className="text-button" href={exportLink("summary")}>
              <Download size={15} />
              导出全部授权统计
            </a>
          </div>
          <div className="track-grid">
            {Object.entries(tracks).map(([key, label], i) => {
              const cs = all.filter((c) => c.track === key);
              return (
                <Link
                  key={key}
                  href={`/workspace/companies?track=${key}`}
                  className={`track-card track-${i}`}
                >
                  <div>
                    <span>{label}</span>
                    <ArrowUpRight size={18} />
                  </div>
                  <strong>
                    {cs.length}
                    <small> 家公司 / 团队</small>
                  </strong>
                  <p>
                    <Star size={13} />
                    {cs.filter((c) => isPriority(c.serviceLevel)).length} 家
                    {priorityLabel}{" "}
                    <span>{cs.flatMap((c) => c.projects).length} 个项目</span>
                  </p>
                </Link>
              );
            })}
          </div>
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>近期跟进</h2>
                <p className="hint">
                  包含逾期与未来 7 天；按项目状态的结束标记判断是否需跟进。
                </p>
              </div>
              <Link className="text-button" href="/workspace/todos">
                查看所有未完成 <ArrowUpRight size={15} />
              </Link>
            </div>
            {projectTable(
              all
                .flatMap((c) =>
                  c.projects
                    .filter(
                      (p) =>
                        isOpen(p.status) &&
                        p.nextFollowUp &&
                        p.nextFollowUp <= followUpLimit(),
                    )
                    .map((p) => ({ company: c, project: p })),
                )
                .sort((a, b) =>
                  (a.project.nextFollowUp || "").localeCompare(
                    b.project.nextFollowUp || "",
                  ),
                )
                .slice(0, 8),
              false,
            )}
          </section>
        </>
      )}
      {["companies", "todos", "finance"].includes(module) && (
        <>
          {filtersBar}
          {module === "companies" && (
            <section className="panel">
              <div className="panel-heading">
                <h2>
                  客户档案 <span className="count">{visible.length}</span>
                </h2>
                <div className="row-actions">
                  <a href={exportLink("companies")}>
                    <Download size={14} />
                    导出客户清单
                  </a>
                  <a href={exportLink("summary")}>导出全部统计</a>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>公司 / 团队</th>
                      <th>赛道 / 公司等级</th>
                      <th>项目概况 / 最近进展</th>
                      <th>财务摘要</th>
                      <th>联系人</th>
                      <th>参与同事</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.slice((page - 1) * 25, page * 25).map((c) => (
                      <tr key={c.id}>
                        <td>
                          <Link
                            className="company-link"
                            href={`/workspace/companies/${c.id}`}
                          >
                            {c.name}
                          </Link>
                          <small>
                            {c.entityType === "team" ? "团队" : "公司"} ·{" "}
                            {c.industry || "领域待填写"}
                          </small>
                        </td>
                        <td>
                          {tracks[c.track]}
                          <small
                            className={
                              isPriority(c.serviceLevel) ? "star-text" : ""
                            }
                          >
                            {levels[c.serviceLevel as keyof typeof levels]}
                          </small>
                        </td>
                        <td>
                          {c.projects.length} 个项目 ·{" "}
                          {c.projects.filter((p) => isOpen(p.status)).length}{" "}
                          个未完成
                          <small>
                            {[...new Set(c.projects.map(categoryLabel))].join(
                              " / ",
                            ) || "尚无项目"}
                          </small>
                          <small>
                            {dateTime(
                              c.projects
                                .map((p) => p.progressUpdatedAt)
                                .filter(Boolean)
                                .sort()
                                .at(-1) || c.updatedAt,
                            )}
                          </small>
                        </td>
                        <td>
                          待回款{" "}
                          {currency(sumMoney(c.contracts.map(pendingAmount)))}
                          <small>
                            已收{" "}
                            {currency(
                              sumMoney(c.contracts.map((k) => k.received)),
                            )}
                          </small>
                        </td>
                        <td>
                          {c.contact || "—"}
                          <small>{c.phone}</small>
                        </td>
                        <td>{c.participants.map((p) => p.name).join("、")}</td>
                        <td>
                          <div className="row-actions">
                            <Link href={`/workspace/companies/${c.id}`}>
                              查看
                            </Link>
                            {admin && (
                              <>
                                <button
                                  onClick={() =>
                                    setEdit({ kind: "project", company: c })
                                  }
                                >
                                  新建项目
                                </button>
                                <button
                                  onClick={() =>
                                    setEdit({ kind: "company", company: c })
                                  }
                                >
                                  编辑
                                </button>
                                <button
                                  onClick={() =>
                                    setEdit({
                                      kind: "classification",
                                      company: c,
                                    })
                                  }
                                >
                                  分类定级
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!visible.length && (
                  <Empty
                    text="暂无客户档案"
                    detail={
                      admin
                        ? "点击「新建客户」，从第一份客户档案开始。"
                        : "暂无获授权项目关联的客户。"
                    }
                  />
                )}
              </div>
              <Pagination
                total={visible.length}
                page={page}
                setPage={setPage}
              />
            </section>
          )}
          {module === "companies" && (
            <section className="panel">
              <div className="panel-heading">
                <h2>
                  咨询项目 <span className="count">{projectRows.length}</span>
                </h2>
                <a className="text-button" href={exportLink("projects")}>
                  <Download size={15} />
                  导出项目清单
                </a>
              </div>
              {projectTable(projectRows)}
            </section>
          )}
          {module === "todos" && (
            <section className="panel">
              <div className="panel-heading">
                <div className="tabs">
                  {[
                    ["all", "所有未完成"],
                    ["upcoming", "近期跟进"],
                    [
                      "reminders",
                      `站内提醒 ${notices.filter((n) => !n.readAt).length || ""}`,
                    ],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      className={tab === key ? "active" : ""}
                      onClick={() => {
                        setTab(key);
                        setPage(1);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <a className="text-button" href={exportLink("open")}>
                  <Download size={15} />
                  导出未完成清单
                </a>
              </div>
              {tab === "reminders" ? (
                <div className="reminder-list">
                  {notices.map((n) => (
                    <article
                      className={`reminder ${n.readAt ? "read" : ""}`}
                      key={n.id}
                    >
                      <div className="panel-heading">
                        <h3>{n.readAt ? "进度提醒" : "● 新进度提醒"}</h3>
                        <span className="hint">{dateTime(n.createdAt)}</span>
                        {!n.readAt && (
                          <button
                            className="text-button plain"
                            disabled={working}
                            onClick={() =>
                              action(async () => {
                                await api(`notifications/${n.id}`, {
                                  method: "PATCH",
                                });
                                setNotices((ns) =>
                                  ns.map((x) =>
                                    x.id === n.id
                                      ? {
                                          ...x,
                                          readAt: new Date().toISOString(),
                                        }
                                      : x,
                                  ),
                                );
                              })
                            }
                          >
                            标为已读
                          </button>
                        )}
                      </div>
                      <p className="hint">请反馈并更新以下项目的进展：</p>
                      {n.projects.map((p) => (
                        <Link
                          key={p.id}
                          className="reminder-project"
                          href={`/workspace/companies/${p.companyId}`}
                        >
                          <strong>
                            {p.companyName} / {p.name}
                          </strong>
                          <span className="pre-line">
                            当前：{p.latestProgress || "待更新"}
                            <br />
                            下一步：{p.nextAction || "待明确"} ·{" "}
                            {p.nextFollowUp || "日期待安排"}
                          </span>
                        </Link>
                      ))}
                    </article>
                  ))}
                  {!notices.length && (
                    <Empty
                      text="暂无站内提醒"
                      detail="后台按周期提醒有关项目授权的参与同事。"
                    />
                  )}
                </div>
              ) : (
                <>
                  <p className="table-note">
                    {tab === "upcoming"
                      ? "逾期及今天起 7 天内需跟进的未完成项目。"
                      : "包含未开始、跟进中、等待反馈、暂缓，以及尚未安排日期的项目。"}
                  </p>
                  {projectTable(projectRows)}
                  <div className="panel-footer">
                    <button
                      className="btn"
                      disabled={working}
                      onClick={() =>
                        action(async () => {
                          const text = projectRows
                            .map(
                              ({ company: c, project: p }) =>
                                `${c.name} / ${p.name}\n参与同事：${c.participants.map((x) => x.name).join("、")}\n当前：${p.latestProgress || "待更新"}\n下一步：${p.nextAction || "待填写"}\n跟进日期：${p.nextFollowUp || "待安排"}`,
                            )
                            .join("\n\n");
                          await navigator.clipboard.writeText(
                            text || "暂无未完成项目",
                          );
                          setMessage("提醒文本已复制，可自行发送给有关同事。");
                        })
                      }
                    >
                      复制提醒文本
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
          {module === "finance" && (
            <>
              <div className="stats-grid">
                <Stat
                  label="合同总金额"
                  value={currency(
                    sumMoney(contractRows.map(({ contract: k }) => k.amount)),
                  )}
                />
                <Stat
                  label="待回款"
                  value={currency(
                    sumMoney(
                      contractRows.map(({ contract: k }) => pendingAmount(k)),
                    ),
                  )}
                />
                <Stat
                  label="累计已收款"
                  value={currency(
                    sumMoney(contractRows.map(({ contract: k }) => k.received)),
                  )}
                />
                <Stat
                  label="累计支出"
                  value={currency(
                    sumMoney(contractRows.map(({ contract: k }) => k.cost)),
                  )}
                />
              </div>
              <section className="panel">
                <div className="panel-heading">
                  <h2>合同与财务记录</h2>
                  <p className="hint">在客户详情的财务情况中新增记录</p>
                </div>
                {financeTable(contractRows)}
              </section>
            </>
          )}
        </>
      )}
      {module === "files" && (
        <FileCenter
          key={`${data.me.role}-${data.me.projectIds.slice().sort().join(",")}`}
          admin={admin}
        />
      )}
      {module === "detail" &&
        (company ? (
          <>
            <Link className="text-button back-link" href="/workspace/companies">
              ← 返回客户档案
            </Link>
            <div className="company-summary">
              <div>
                <span className="tag">{tracks[company.track]}</span>
                <span className="tag">
                  {levels[company.serviceLevel as keyof typeof levels]}
                </span>
                <p>
                  联系人：{company.contact || "待填写"} ·{" "}
                  {company.phone || "暂无联系方式"}
                </p>
                <p>
                  参与同事：{company.participants.map((p) => p.name).join("、")}
                </p>
              </div>
              <div className="row-actions">
                {admin && (
                  <>
                    <button
                      onClick={() =>
                        setEdit({ kind: "classification", company })
                      }
                    >
                      调整分类与等级
                    </button>
                    <button
                      onClick={() => setEdit({ kind: "company", company })}
                    >
                      编辑客户档案
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="tabs detail-tabs">
              {[
                ["projects", "咨询项目"],
                ["logs", "历史跟进"],
                ["materials", "项目材料"],
                ["finance", "财务情况"],
                ["info", "客户信息"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  className={tab === key ? "active" : ""}
                  onClick={() => {
                    setTab(key);
                    setPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "projects" && (
              <section className="panel">
                <div className="panel-heading">
                  <h2>咨询项目 · {company.projects.length}</h2>
                  {admin && (
                    <button
                      className="btn primary"
                      onClick={() => setEdit({ kind: "project", company })}
                    >
                      <Plus size={16} />
                      新建项目
                    </button>
                  )}
                </div>
                {projectTable(
                  company.projects.map((p) => ({ company, project: p })),
                )}
              </section>
            )}
            {tab === "logs" && (
              <section className="panel">
                <div className="panel-heading">
                  <h2>历史跟进记录</h2>
                  <p className="hint">
                    记录人和时间由系统保存，历史内容不可覆盖
                  </p>
                </div>
                <div className="timeline">
                  {company.logs.map((l) => (
                    <article key={l.id}>
                      <span className="timeline-dot" />
                      <div className="panel-heading">
                        <h3>
                          {
                            company.projects.find((p) => p.id === l.projectId)
                              ?.name
                          }
                        </h3>
                        <small>
                          {l.authorName} · {dateTime(l.createdAt)}
                        </small>
                      </div>
                      {l.statusName && (
                        <p className="hint">当时状态：{l.statusName}</p>
                      )}
                      <p className="pre-line">{l.content}</p>
                      {l.contractChange && (
                        <ContractChange
                          change={l.contractChange}
                          kind={l.recordKind}
                        />
                      )}
                      {!!l.attachments?.length && (
                        <div className="progress-attachments">
                          <strong>本次附件</strong>
                          {l.attachments.map((f) => (
                            <div className="upload-result" key={f.id}>
                              <span>
                                {f.fileName} · {(f.size / 1024).toFixed(1)} KB
                              </span>
                              <span className="row-actions">
                                {[
                                  "image/png",
                                  "image/jpeg",
                                  "application/pdf",
                                ].includes(f.mimeType) && (
                                  <a
                                    className="text-button"
                                    href={`/api/files/${f.id}?preview=1`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    查看
                                  </a>
                                )}
                                <a
                                  className="text-button"
                                  href={`/api/files/${f.id}`}
                                >
                                  下载
                                </a>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="hint pre-line">
                        下一步：{l.nextAction || "待填写"} · 跟进日期：
                        {l.nextFollowUp || "待安排"}
                      </p>
                    </article>
                  ))}
                  {!company.logs.length && (
                    <Empty
                      text="暂无历史跟进"
                      detail="在项目中点击「记进展」即可添加。"
                    />
                  )}
                </div>
              </section>
            )}
            {tab === "materials" && (
              <FilesPanel company={company} writable={writable} admin={admin} />
            )}
            {tab === "finance" && (
              <section className="panel">
                <div className="panel-heading">
                  <h2>财务情况</h2>
                  {writable && (
                    <button
                      className="btn primary"
                      onClick={() => setEdit({ kind: "contract", company })}
                    >
                      <Plus size={16} />
                      新建财务合同
                    </button>
                  )}
                </div>
                {financeTable(
                  company.contracts.map((k) => ({ company, contract: k })),
                )}
              </section>
            )}
            {tab === "info" && (
              <section className="panel">
                <div className="panel-heading">
                  <h2>客户信息</h2>
                </div>
                <dl className="info-grid">
                  {[
                    ["名称", company.name],
                    [
                      "主体类型",
                      company.entityType === "team" ? "团队" : "公司",
                    ],
                    ["行业领域", company.industry],
                    ["赛道", tracks[company.track]],
                    [
                      "服务等级",
                      levels[company.serviceLevel as keyof typeof levels],
                    ],
                    ["联系人", company.contact],
                    ["联系方式", company.phone],
                    [
                      "参与同事",
                      company.participants.map((p) => p.name).join("、"),
                    ],
                    ...(admin
                      ? [
                          ["关注要点", company.focus],
                          ["备注", company.notes],
                        ]
                      : []),
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd className="pre-line">{value || "未填写"}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </>
        ) : (
          <Empty
            text="客户不存在或当前账号无权访问"
            detail="请联系管理员核对项目授权。"
          />
        ))}
      {module === "members" && admin && (
        <>
          <section className="panel">
            <div className="panel-heading">
              <h2>
                团队成员 <span className="count">{members.length}</span>
              </h2>
              <p className="hint">角色与项目授权即时生效</p>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>成员</th>
                    <th>角色</th>
                    <th>状态</th>
                    <th>项目范围</th>
                    <th>提醒渠道</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.name}</strong>
                        <small>{m.email}</small>
                      </td>
                      <td>
                        {roles[m.role]}
                        {m.isRoot && <small>环境变量管理</small>}
                      </td>
                      <td>
                        {m.status === "active"
                          ? "启用"
                          : m.status === "disabled"
                            ? "停用"
                            : "待开通"}
                        {m.mustChangePassword && <small>需修改初始密码</small>}
                      </td>
                      <td>
                        {m.role === "admin"
                          ? "全部项目"
                          : `${m.projectIds.length} 个项目`}
                      </td>
                      <td>
                        站内{m.emailNotifications ? " · 邮件" : ""}
                        {m.hasWebhook ? " · 企业微信" : ""}
                      </td>
                      <td>
                        {!m.isRoot && m.id !== data.me.id ? (
                          <button
                            className="text-button plain"
                            onClick={() =>
                              setEdit({ kind: "member", member: m })
                            }
                          >
                            编辑 / 授权
                          </button>
                        ) : (
                          <span className="hint">
                            {m.isRoot ? "通过 .env 管理" : "当前账号"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <div className="panel-heading">
              <h2>最近操作记录</h2>
              <p className="hint">保留最近 200 条用于查看</p>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>操作人</th>
                    <th>操作</th>
                    <th>对象编号</th>
                  </tr>
                </thead>
                <tbody>
                  {audits.map((a) => (
                    <tr key={a.id}>
                      <td>{dateTime(a.createdAt)}</td>
                      <td>{a.actor || "系统"}</td>
                      <td>{a.action}</td>
                      <td className="hint">{a.entityId || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {module === "settings" && admin && (
        <SettingsPanel dictionaries={data.dictionaries} refresh={refresh} />
      )}
      {module === "todos" && tab === "reminders" && (
        <PreferencesPanel
          key={data.me.version}
          me={data.me}
          refresh={async () => {
            await refresh();
            setMessage("保存成功，记录已更新。");
          }}
        />
      )}
      {edit && (
        <Editor
          edit={edit}
          data={data}
          members={members}
          close={closeEdit}
          refresh={async () => {
            await refresh();
            setMessage("保存成功，记录已更新。");
          }}
        />
      )}
      {attachmentContract &&
        (() => {
          const c = all.find((c) => c.id === attachmentContract.companyId);
          return (
            c && (
              <div className="modal-backdrop">
                <div
                  className="modal file-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-label="合同附件"
                >
                  <div className="panel-heading">
                    <h2>合同附件</h2>
                    <button
                      className="btn"
                      onClick={() => setAttachmentContract(null)}
                    >
                      关闭
                    </button>
                  </div>
                  <FilesPanel
                    key={`${attachmentContract.id}-${attachmentContract.version}`}
                    company={c}
                    contract={attachmentContract}
                    admin={admin}
                    writable={writable}
                  />
                </div>
              </div>
            )
          );
        })()}
    </WorkspaceShell>
  );
}
function Status({
  value,
  label,
  closed,
}: {
  value: string;
  label: string;
  closed: boolean;
}) {
  return (
    <span className={`tag status-${closed ? "completed" : "in_progress"}`}>
      {label || value}
    </span>
  );
}
function ContractChange({
  change,
  kind,
}: {
  change: ProgressContractChange;
  kind: string;
}) {
  const { before, after } = change;
  const fields: {
    key: keyof typeof after;
    label: string;
    format?: (value: string) => string;
  }[] = [
    { key: "name", label: "合同 / 收费事项" },
    {
      key: "status",
      label: "确认情况",
      format: (v) => contractStates[v as keyof typeof contractStates] || v,
    },
    {
      key: "feeType",
      label: "收费方式",
      format: (v) => fees[v as keyof typeof fees] || v,
    },
    ...(
      [
        ["amount", "合同金额"],
        ["received", "累计收款"],
        ["invoiced", "累计开票"],
        ["cost", "累计支出"],
      ] as const
    ).map(([key, label]) => ({ key, label, format: currency })),
    { key: "paymentDue", label: "约定回款日期" },
    { key: "terms", label: "收费约定 / 备注" },
  ];
  const changed = fields.filter(
    (f) => !before || before[f.key] !== after[f.key],
  );
  const display = (field: (typeof fields)[number], value: string | null) =>
    value ? field.format?.(value) || value : "未填写";
  return (
    <details className="progress-finance">
      <summary>
        {kind === "finance" ? "财务记录" : "合同记录"} · {after.name}
        {!before ? "（新建）" : "（查看变更）"}
      </summary>
      {changed.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>项目</th>
                {before && <th>修改前</th>}
                <th>{before ? "修改后" : "本次录入"}</th>
              </tr>
            </thead>
            <tbody>
              {changed.map((f) => (
                <tr key={f.key}>
                  <td>{f.label}</td>
                  {before && (
                    <td className="pre-line">{display(f, before[f.key])}</td>
                  )}
                  <td className="pre-line">{display(f, after[f.key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="hint">本次确认合同及财务信息，金额和条款未变。</p>
      )}
    </details>
  );
}
function Stat({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string | number;
  detail?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="stat-card">
      <div>
        <span>{label}</span>
        {icon}
      </div>
      <strong>{value}</strong>
      {detail && <p>{detail}</p>}
    </div>
  );
}
function Empty({ text, detail }: { text: string; detail: string }) {
  return (
    <div className="business-empty">
      <Building2 size={30} strokeWidth={1.3} />
      <h3>{text}</h3>
      <p>{detail}</p>
    </div>
  );
}
function Pagination({
  total,
  page,
  setPage,
}: {
  total: number;
  page: number;
  setPage: (page: number) => void;
}) {
  const max = Math.max(1, Math.ceil(total / 25));
  return (
    total > 25 && (
      <div className="pagination">
        <span>
          共 {total} 条 · 第 {page} / {max} 页
        </span>
        <button
          className="btn"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          上一页
        </button>
        <button
          className="btn"
          disabled={page >= max}
          onClick={() => setPage(page + 1)}
        >
          下一页
        </button>
      </div>
    )
  );
}

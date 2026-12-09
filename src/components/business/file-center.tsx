"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Search, RefreshCw, Download } from "lucide-react";
import {
  fileResultKinds,
  type FileResultKind,
  type FileSearchPage,
  type FileSearchResult,
} from "@/features/shared/types";
import { api, dateTime, errorText } from "./client";
import { SaveForm } from "./forms";

type QueuedFile = { key: string; file: File; sent?: boolean; error?: string };

export function FileCenter({ admin }: { admin: boolean }) {
  const [tab, setTab] = useState("all"),
    [q, setQ] = useState(""),
    [kind, setKind] = useState<FileResultKind | "all">("all"),
    [page, setPage] = useState(1),
    [result, setResult] = useState<FileSearchPage | null>(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [queue, setQueue] = useState<QueuedFile[]>([]),
    [busy, setBusy] = useState(false),
    [edit, setEdit] = useState<{
      file: FileSearchResult;
      retire: boolean;
    } | null>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const params = new URLSearchParams({
          q,
          kind: tab === "templates" ? "template" : kind,
          page: String(page),
        });
        const next = await api<FileSearchPage>(`files/search?${params}`);
        if (live) {
          setResult(next);
          setError("");
        }
      } catch (e) {
        if (live) {
          setResult(null);
          setError(errorText(e));
        }
      }
    };
    const timer = setTimeout(load, 250);
    const poll = setInterval(load, 30000);
    window.addEventListener("focus", load);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener("focus", load);
    };
  }, [tab, q, kind, page, revision]);

  function refresh() {
    setResult(null);
    setRevision((r) => r + 1);
  }
  function changeSearch(value: string) {
    setQ(value);
    setPage(1);
    setResult(null);
  }
  async function upload() {
    setBusy(true);
    try {
      for (const item of queue.filter((item) => !item.sent)) {
        const body = new FormData();
        body.set("file", item.file);
        body.set("key", item.key);
        try {
          await api("templates", { method: "POST", body });
          setQueue((old) =>
            old.map((f) =>
              f.key === item.key ? { ...f, sent: true, error: undefined } : f,
            ),
          );
        } catch (e) {
          setQueue((old) =>
            old.map((f) =>
              f.key === item.key ? { ...f, error: errorText(e) } : f,
            ),
          );
        }
      }
      setPage(1);
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="tabs" role="tablist" aria-label="文件范围">
        {[
          ["all", "全部文件"],
          ["templates", "模板文件"],
        ].map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? "active" : ""}
            onClick={() => {
              setTab(value);
              setPage(1);
              setResult(null);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{tab === "templates" ? "公共模板" : "合同与文件"}</h2>
            <p className="hint">
              {tab === "templates"
                ? "模板合同、项目表等公共资料，团队成员均可下载使用。"
                : "搜索文件名、合同名、项目名或客户名；显示当前账号可访问的资料。"}
            </p>
          </div>
          <button className="btn" onClick={refresh}>
            <RefreshCw size={15} />
            刷新列表
          </button>
        </div>
        <div className="filters">
          <div className="search">
            <Search size={16} />
            <input
              aria-label="搜索合同和文件"
              placeholder="搜索文件 / 合同 / 项目 / 客户"
              value={q}
              maxLength={200}
              onChange={(e) => changeSearch(e.target.value)}
            />
          </div>
          {tab === "all" && (
            <select
              aria-label="文件类型"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as typeof kind);
                setPage(1);
                setResult(null);
              }}
            >
              <option value="all">全部类型</option>
              {Object.entries(fileResultKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <button
            className="btn"
            onClick={() => {
              changeSearch("");
              setKind("all");
            }}
          >
            重置
          </button>
        </div>
        {tab === "templates" && admin && (
          <fieldset className="upload-area" disabled={busy}>
            <legend>上传公共模板</legend>
            <label>
              选择模板文件
              <input
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.txt"
                onChange={(e) => {
                  const files = [...(e.target.files || [])];
                  e.target.value = "";
                  if (files.length > 10) {
                    setError("每批最多选择 10 个文件");
                    return;
                  }
                  if (files.some((f) => !f.size || f.size > 20 * 1024 * 1024)) {
                    setError("每个文件须大于 0 且不超过 20 MB");
                    return;
                  }
                  setQueue(
                    files.map((file) => ({ key: crypto.randomUUID(), file })),
                  );
                  setError("");
                }}
              />
            </label>
            <p className="hint">
              支持 Word、PDF、PPT、Excel、PNG/JPG、TXT；单个最大 20 MB，每批最多
              10 个。同名文件会分别保留。
            </p>
            {queue.map((f) => (
              <div className="upload-result" key={f.key}>
                <span>{f.file.name}</span>
                <span className={f.error ? "error-text" : "hint"}>
                  {f.sent
                    ? "上传成功"
                    : f.error || (busy ? "上传中…" : "待上传")}
                </span>
              </div>
            ))}
            {queue.some((f) => !f.sent) && (
              <button className="btn primary" onClick={upload}>
                {busy
                  ? "正在上传…"
                  : queue.some((f) => f.error)
                    ? "重试失败文件"
                    : "开始上传"}
              </button>
            )}
            {queue.length > 0 && (
              <button className="btn" onClick={() => setQueue([])}>
                清空本批
              </button>
            )}
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!result && !error && (
          <p className="hint" role="status">
            正在读取文件…
          </p>
        )}
        {result && (
          <>
            <p className="hint file-result-count" role="status">
              共 {result.total} 条结果
            </p>
            {result.items.length > 0 ? (
              <div className="table-wrap">
                <table className="file-results">
                  <thead>
                    <tr>
                      <th>名称 / 类型</th>
                      <th>归属</th>
                      <th>大小</th>
                      <th>上传人 / 时间</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((file) => {
                      const download = `/api/${file.kind === "template" ? "templates" : "files"}/${file.id}`;
                      const contractLink =
                        file.contractId && file.companyId
                          ? `/workspace/companies/${file.companyId}?tab=finance#contract-${file.contractId}`
                          : null;
                      return (
                        <tr key={`${file.kind}-${file.id}`}>
                          <td className="file-name">
                            <strong>{file.name}</strong>
                            <span className="tag">
                              {fileResultKinds[file.kind]}
                            </span>
                          </td>
                          <td>
                            {file.kind === "template" ? (
                              "团队公共资料"
                            ) : (
                              <>
                                <Link
                                  className="company-link"
                                  href={`/workspace/companies/${file.companyId}`}
                                >
                                  {file.companyName}
                                </Link>
                                <small>
                                  {file.projectName || "公司级（仅管理员）"}
                                </small>
                                {file.contractName &&
                                  file.kind !== "contract_record" && (
                                    <small>{file.contractName}</small>
                                  )}
                              </>
                            )}
                          </td>
                          <td>
                            {file.size === null
                              ? "—"
                              : `${(file.size / 1024).toFixed(1)} KB`}
                          </td>
                          <td>
                            {file.uploaderName || "—"}
                            <small>{dateTime(file.createdAt)}</small>
                          </td>
                          <td>
                            <div className="row-actions">
                              {file.kind !== "contract_record" && (
                                <>
                                  {[
                                    "application/pdf",
                                    "image/png",
                                    "image/jpeg",
                                  ].includes(file.mimeType || "") && (
                                    <a
                                      href={`${download}?preview=1`}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      预览
                                    </a>
                                  )}
                                  <a href={download}>
                                    <Download size={13} />
                                    下载
                                  </a>
                                </>
                              )}
                              {contractLink && (
                                <Link href={contractLink}>查看合同</Link>
                              )}
                              {file.kind === "template" && admin && (
                                <>
                                  <button
                                    onClick={() =>
                                      setEdit({ file, retire: false })
                                    }
                                  >
                                    重命名
                                  </button>
                                  <button
                                    onClick={() =>
                                      setEdit({ file, retire: true })
                                    }
                                  >
                                    下架
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
            <div className="business-empty">
                <h3>暂无符合条件的资料</h3>
                <p>调整搜索关键词或类型后重试。</p>
              </div>
            )}
            {(result.total > 25 || page > 1) && (
              <div className="pagination">
                <span>
                  共 {result.total} 条 · 第 {page} /{" "}
                  {Math.max(1, Math.ceil(result.total / 25))} 页
                </span>
                <button
                  className="btn"
                  disabled={page === 1}
                  onClick={() => {
                    setPage((p) => p - 1);
                    setResult(null);
                  }}
                >
                  上一页
                </button>
                <button
                  className="btn"
                  disabled={page * 25 >= result.total}
                  onClick={() => {
                    setPage((p) => p + 1);
                    setResult(null);
                  }}
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {edit && (
        <SaveForm
          key={`${edit.file.id}-${edit.retire}`}
          title={edit.retire ? "下架公共模板" : "重命名公共模板"}
          initial={{ fileName: edit.file.name, version: edit.file.version }}
          submitLabel={edit.retire ? "确认下架" : "保存"}
          fields={
            edit.retire
              ? []
              : [
                  {
                    name: "fileName",
                    label: "文件名（保留扩展名）",
                    required: true,
                    max: 180,
                  },
                ]
          }
          close={() => setEdit(null)}
          latest={async () =>
            api<Record<string, unknown>>(`templates/${edit.file.id}/metadata`)
          }
          save={async (form, version) => {
            await api(`templates/${edit.file.id}`, {
              method: edit.retire ? "DELETE" : "PATCH",
              body: JSON.stringify({ fileName: form.get("fileName"), version }),
            });
          }}
          onSaved={() => {
            setPage(1);
            refresh();
          }}
        >
          {edit.retire && (
            <p className="hint wide">
              下架“{edit.file.name}”后，成员将无法搜索、预览或下载此模板。
            </p>
          )}
        </SaveForm>
      )}
    </>
  );
}

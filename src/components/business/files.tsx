"use client";
import { useCallback, useEffect, useState } from "react";
import type { Company, Contract, Attachment } from "@/features/shared/types";
import { api, dateTime, errorText } from "./client";
type Upload = {
  key: string;
  file: File;
  status: "ready" | "sending" | "sent" | "failed";
  error?: string;
  projectId: string;
};
export function FilesPanel({
  company,
  contract,
  writable,
  admin,
}: {
  company: Company;
  contract?: Contract;
  writable: boolean;
  admin: boolean;
}) {
  const [files, setFiles] = useState<Attachment[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [target, setTarget] = useState(admin ? "" : company.projects[0]?.id || ""),
    [queue, setQueue] = useState<Upload[]>([]),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const rows = await api<Attachment[]>(
        `files?companyId=${company.id}&kind=${contract ? "contract" : "material"}${contract ? `&contractId=${contract.id}` : ""}`,
      );
      setFiles(rows);
      setError("");
    } catch (e) {
      setFiles([]);
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [company.id, contract]);
  useEffect(() => {
    let live = true;
    const run = async () => {
      if (live) await load();
    };
    void run();
    const timer = setInterval(run, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [load]);
  async function upload() {
    setBusy(true);
    for (const item of queue.filter((i) =>
      ["ready", "failed"].includes(i.status),
    )) {
      const update = (patch: Partial<Upload>) =>
        setQueue((q) =>
          q.map((i) => (i.key === item.key ? { ...i, ...patch } : i)),
        );
      update({ status: "sending", error: "" });
      const f = new FormData();
      f.set("file", item.file);
      f.set("companyId", company.id);
      f.set("kind", contract ? "contract" : "material");
      f.set("key", item.key);
      if (contract) f.set("contractId", contract.id);
      else if (item.projectId) f.set("projectId", item.projectId);
      try {
        await api("files", { method: "POST", body: f });
        update({ status: "sent" });
      } catch (e) {
        update({ status: "failed", error: errorText(e) });
      }
    }
    await load();
    setBusy(false);
  }
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{contract ? `合同附件 · ${contract.name}` : "项目材料"}</h2>
          <p className="hint">私有存储 · 每个文件最大 20 MB · 每批最多 10 个</p>
        </div>
        <button className="btn" onClick={load}>
          刷新列表
        </button>
      </div>
      {writable && (
        <div className="upload-area">
          {!contract && (
            <label>
              本批文件归属
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                disabled={busy || queue.length > 0}
              >
                {admin && <option value="">公司级（仅管理员）</option>}
                {company.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            选择文件
            <input
              type="file"
              multiple
              disabled={busy}
              accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.txt"
              onChange={(e) => {
                const picked = [...(e.target.files || [])];
                if (picked.length > 10) {
                  setError("每批最多选择 10 个文件");
                  e.target.value = "";
                  return;
                }
                if (picked.some((f) => !f.size || f.size > 20 * 1024 * 1024)) {
                  setError("每个文件须大于 0 且不超过 20 MB");
                  e.target.value = "";
                  return;
                }
                setQueue(
                  picked.map((file) => ({
                    key: crypto.randomUUID(),
                    file,
                    status: "ready",
                    projectId: target,
                  })),
                );
                setError("");
                e.target.value = "";
              }}
            />
          </label>
          <p className="hint">
            支持
            Word、PDF、PPT、Excel、PNG/JPG、TXT。失败项可重试，成功项不会重复上传。重新选文件会建立新批次。
          </p>
          {queue.length > 0 && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                setQueue([]);
                setError("");
              }}
            >
              清空本批，重新选择归属与文件
            </button>
          )}
          {queue.map((q) => (
            <div key={q.key} className="upload-result">
              <span>{q.file.name}</span>
              <span className={q.status === "failed" ? "error-text" : ""}>
                {
                  {
                    ready: "待上传",
                    sending: "上传中…",
                    sent: "上传成功",
                    failed: q.error || "上传失败",
                  }[q.status]
                }
              </span>
            </div>
          ))}
          {queue.some((q) => q.status !== "sent") && (
            <button className="btn primary" disabled={busy} onClick={upload}>
              {busy
                ? "正在上传…"
                : queue.some((q) => q.status === "failed")
                  ? "重试失败文件"
                  : "开始上传"}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="hint">正在读取文件…</p>
      ) : files.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>文件名</th>
                <th>归属</th>
                <th>大小</th>
                <th>上传人 / 时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.id}>
                  <td>{f.fileName}</td>
                  <td>
                    {f.projectName}
                    {f.progressLogId && <small>跟进记录附件</small>}
                  </td>
                  <td>{(f.size / 1024).toFixed(1)} KB</td>
                  <td>
                    {f.uploaderName}
                    <small>{dateTime(f.createdAt)}</small>
                  </td>
                  <td>
                    {["image/png", "image/jpeg", "application/pdf"].includes(
                      f.mimeType,
                    ) && (
                      <a
                        className="text-button"
                        href={`/api/files/${f.id}?preview=1`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查看
                      </a>
                    )}
                    <a className="text-button" href={`/api/files/${f.id}`}>
                      下载
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty-copy">暂无可查看的文件</p>
      )}
    </section>
  );
}

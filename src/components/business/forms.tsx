"use client";
import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import type {
  Company,
  Project,
  Contract,
  MemberView,
  WorkspaceData,
} from "@/features/shared/types";
import {
  dictionaryLabels,
  type DictionaryKind,
  contractStates,
  fees,
  roles,
} from "@/features/shared/catalog";
import { api, ApiError, errorText } from "./client";

type RecordData = Record<string, unknown>;
type Field = {
  name: string;
  label: string;
  type?:
    | "textarea"
    | "select"
    | "number"
    | "date"
    | "password"
    | "email"
    | "checkbox"
    | "datetime-local";
  options?: Record<string, string>;
  optionOrder?: string[];
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  max?: number;
  step?: string;
  min?: number;
  resetKey?: string;
  showWhen?: { name: string; value: string };
};
export type Edit = {
  kind:
    | "company"
    | "classification"
    | "project"
    | "progress"
    | "contract"
    | "member";
  company?: Company;
  project?: Project;
  contract?: Contract;
  member?: MemberView;
};
export function FieldInput({
  field: f,
  value,
}: {
  field: Field;
  value: unknown;
}) {
  const str = value == null ? "" : String(value);
  return (
    <label className={f.type === "textarea" ? "wide" : ""}>
      {f.label}
      {f.required && <span className="required"> *</span>}
      {f.type === "select" ? (
        <select
          name={f.name}
          defaultValue={str}
          required={f.required}
          disabled={f.disabled}
        >
          {(f.optionOrder || Object.keys(f.options || {})).map((v) => (
            <option value={v} key={v}>
              {f.options?.[v]}
            </option>
          ))}
        </select>
      ) : f.type === "textarea" ? (
        <textarea
          name={f.name}
          defaultValue={str}
          rows={3}
          maxLength={f.max || 10000}
          required={f.required}
          disabled={f.disabled}
        />
      ) : f.type === "checkbox" ? (
        <input
          name={f.name}
          type="checkbox"
          defaultChecked={Boolean(value)}
          disabled={f.disabled}
        />
      ) : (
        <input
          name={f.name}
          type={f.type || "text"}
          defaultValue={str}
          required={f.required}
          disabled={f.disabled}
          maxLength={f.max || 200}
          min={f.min ?? (f.type === "number" ? 0 : undefined)}
          step={f.step || (f.type === "number" ? "0.01" : undefined)}
          autoComplete={f.type === "password" ? "new-password" : undefined}
        />
      )}{" "}
      {f.hint && <small className="hint">{f.hint}</small>}
    </label>
  );
}
export function SaveForm({
  title,
  initial,
  fields,
  children,
  beforeFields,
  onLatestAccepted,
  close,
  save,
  latest,
  onSaved,
  submitLabel = "保存",
}: {
  title: string;
  initial: RecordData;
  fields: Field[];
  children?: ReactNode | ((busy: boolean) => ReactNode);
  beforeFields?: ReactNode | ((busy: boolean) => ReactNode);
  onLatestAccepted?: (latest: RecordData) => void;
  close?: () => void;
  save: (data: FormData, version: number) => Promise<unknown>;
  latest?: () => Promise<RecordData>;
  onSaved: () => Promise<void> | void;
  submitLabel?: string;
}) {
  const [busy, setBusy] = useState(false),
    [conditions, setConditions] = useState(initial),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState(false),
    [version, setVersion] = useState(Number(initial.version || 1)),
    [newest, setNewest] = useState<RecordData | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!close) return;
    const previous = document.activeElement as HTMLElement | null;
    const el = panel.current;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) close();
      if (event.key === "Tab" && el) {
        const items = el.querySelectorAll<HTMLElement>(
          "button:not(:disabled),input,select,textarea,a[href]",
        );
        const first = items[0],
          last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    el?.querySelector<HTMLElement>("input,select,textarea,button")?.focus();
    document.addEventListener("keydown", onKey);
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = old;
      previous?.focus();
    };
  }, [close, busy]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (conflict) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await save(data, version);
      await onSaved();
      close?.();
    } catch (e) {
      setError(errorText(e));
      setConflict(e instanceof ApiError && e.status === 409);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={close ? "modal-backdrop" : ""}>
      <div
        ref={panel}
        className={close ? "modal" : "panel"}
        role={close ? "dialog" : undefined}
        aria-modal={close ? true : undefined}
        aria-label={title}
      >
        <div className="panel-heading">
          <h2>{title}</h2>
          {close && (
            <button
              className="icon-button"
              type="button"
              aria-label="关闭表单"
              disabled={busy}
              onClick={close}
            >
              <X size={20} />
            </button>
          )}
        </div>
        <form
          onSubmit={submit}
          onChange={(e) => {
            const target = e.target;
            if (target instanceof HTMLSelectElement)
              setConditions((old) => {
                const next = { ...old, [target.name]: target.value };
                for (const field of fields)
                  if (
                    field.showWhen?.name === target.name &&
                    field.showWhen.value !== target.value
                  )
                    next[field.name] = null;
                return next;
              });
          }}
        >
          <div className="form-grid">
            {typeof beforeFields === "function"
              ? beforeFields(busy)
              : beforeFields}
            {fields
              .filter(
                (f) =>
                  !f.showWhen ||
                  conditions[f.showWhen.name] === f.showWhen.value,
              )
              .map((f) => (
                <FieldInput
                  field={{ ...f, disabled: busy || f.disabled }}
                  value={f.showWhen ? conditions[f.name] : initial[f.name]}
                  key={f.name + (f.resetKey || "")}
                />
              ))}
            {typeof children === "function" ? children(busy) : children}
          </div>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {conflict && latest && (
            <div className="conflict">
              <p>输入已保留。请先查看服务器最新记录，核对后再重新保存。</p>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={async () => {
                  try {
                    setNewest(await latest());
                  } catch (e) {
                    setError(errorText(e));
                  }
                }}
              >
                加载最新记录
              </button>
              {newest && (
                <>
                  <dl className="latest-record">
                    {fields
                      .filter(
                        (f) =>
                          f.type !== "password" &&
                          (newest[f.name] !== undefined ||
                            (f.name === "content" &&
                              newest.latestProgress !== undefined) ||
                            (f.name === "extraParticipants" &&
                              newest.participants !== undefined)),
                      )
                      .map((f) => {
                        const value =
                          newest[f.name] ??
                          (f.name === "content"
                            ? newest.latestProgress
                            : f.name === "extraParticipants"
                              ? (newest.participants as { name: string }[])
                                  .map((p) => p.name)
                                  .join("、")
                              : "");
                        return (
                          <div key={f.name}>
                            <dt>{f.label}</dt>
                            <dd>
                              {f.type === "select"
                                ? f.options?.[String(value)] ||
                                  String(value || "未填写")
                                : f.type === "checkbox"
                                  ? value
                                    ? "是"
                                    : "否"
                                  : String(value || "未填写")}
                            </dd>
                          </div>
                        );
                      })}
                    {newest.latestProjectNames !== undefined && (
                      <div>
                        <dt>授权项目</dt>
                        <dd>{String(newest.latestProjectNames)}</dd>
                      </div>
                    )}
                  </dl>
                  <button
                    className="btn"
                    type="button"
                    onClick={() => {
                      setVersion(Number(newest.version));
                      onLatestAccepted?.(newest);
                      setConflict(false);
                      setError("最新记录已核对，请检查保留的输入后点击保存。");
                      setNewest(null);
                    }}
                  >
                    已核对，以当前输入重新保存
                  </button>
                </>
              )}
            </div>
          )}
          <div className="form-actions">
            {close && (
              <button
                type="button"
                className="btn"
                onClick={close}
                disabled={busy}
              >
                取消
              </button>
            )}
            <button className="btn primary" disabled={busy || conflict}>
              {busy ? "正在保存…" : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
const string = (f: FormData, key: string) => String(f.get(key) || "");
const fieldsData = (f: FormData) =>
  Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string"));
const contractValueFields: Field[] = [
  { name: "name", label: "合同 / 收费事项名称", required: true },
  {
    name: "status",
    label: "合同确认情况",
    type: "select",
    options: contractStates,
  },
  { name: "feeType", label: "收费方式", type: "select", options: fees },
  { name: "amount", label: "合同总金额（元）", type: "number", required: true },
  {
    name: "received",
    label: "累计已收款（元）",
    type: "number",
    required: true,
  },
  {
    name: "invoiced",
    label: "累计已开票（元）",
    type: "number",
    required: true,
  },
  { name: "cost", label: "累计支出（元）", type: "number", required: true },
  { name: "paymentDue", label: "约定回款日期", type: "date" },
  { name: "terms", label: "收费约定 / 备注", type: "textarea" },
];
type ProgressUpload = { key: string; file: File; id?: string; error?: string };
function ContractEditor({
  company,
  contract,
  admin,
  close,
  refresh,
}: {
  company: Company;
  contract?: Contract;
  admin: boolean;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const saved = useRef(contract);
  const queueRef = useRef<ProgressUpload[]>([]);
  const [queue, setQueue] = useState<ProgressUpload[]>([]);
  const [fileError, setFileError] = useState("");
  const [partiallySaved, setPartiallySaved] = useState(false);
  function updateQueue(next: ProgressUpload[]) {
    queueRef.current = next;
    setQueue(next);
  }
  async function save(f: FormData, version: number) {
    const current = saved.current;
    const result = await api<Contract>(
      current ? `contracts/${current.id}` : "contracts",
      {
        method: current ? "PATCH" : "POST",
        body: JSON.stringify({
          ...fieldsData(f),
          companyId: company.id,
          projectId: f.get("projectId") || null,
          version: current?.version ?? version,
        }),
      },
    );
    // Keep the created ID and current version if an attachment needs retrying.
    saved.current = result;
    setPartiallySaved(true);
    let failed = false;
    for (const item of queueRef.current) {
      if (item.id) continue;
      const body = new FormData();
      body.set("companyId", company.id);
      body.set("contractId", result.id);
      body.set("kind", "contract");
      body.set("key", item.key);
      body.set("file", item.file);
      try {
        const uploaded = await api<{ id: string }>("files", {
          method: "POST",
          body,
        });
        updateQueue(
          queueRef.current.map((q) =>
            q.key === item.key
              ? { ...q, id: uploaded.id, error: undefined }
              : q,
          ),
        );
      } catch (e) {
        failed = true;
        updateQueue(
          queueRef.current.map((q) =>
            q.key === item.key ? { ...q, error: errorText(e) } : q,
          ),
        );
      }
    }
    if (failed)
      throw new Error(
        "合同已保存，部分附件上传失败。请点击保存重试，或移除失败文件；不会重复创建合同或上传成功的附件。",
      );
  }
  async function latest() {
    const current = await api<WorkspaceData>("workspace");
    const target = current.companies
      .find((c) => c.id === company.id)
      ?.contracts.find((c) => c.id === saved.current?.id);
    if (!target) throw new Error("合同已不存在或授权已变更，请关闭表单刷新");
    return { ...target };
  }
  return (
    <SaveForm
      title={contract ? "编辑财务合同" : "新建财务合同"}
      initial={
        contract
          ? { ...contract }
          : {
              projectId: admin ? "" : company.projects[0]?.id,
              status: "draft",
              feeType: "fixed",
              amount: "0",
              received: "0",
              invoiced: "0",
              cost: "0",
            }
      }
      fields={[
        contractValueFields[0],
        {
          name: "projectId",
          label: "关联项目",
          type: "select",
          options: {
            ...(admin ? { "": "公司级（仅管理员）" } : {}),
            ...Object.fromEntries(company.projects.map((p) => [p.id, p.name])),
          },
          required: !admin,
        },
        ...contractValueFields.slice(1),
      ]}
      close={close}
      save={save}
      latest={latest}
      onLatestAccepted={(record) => {
        if (saved.current)
          saved.current = { ...saved.current, version: Number(record.version) };
      }}
      onSaved={refresh}
    >
      {(busy) => (
        <>
          <p className="hint wide">
            金额为累计值；仅已签署且已触发的收费计入待回款。修改项目关联后，附件访问权限随之变更。
          </p>
          <fieldset className="wide upload-area" disabled={busy}>
            <legend>合同附件</legend>
            <label>
              选择合同文件
              <input
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.txt"
                onChange={(e) => {
                  const files = [...(e.target.files || [])];
                  e.target.value = "";
                  if (files.length + queueRef.current.length > 10) {
                    setFileError("每批最多选择 10 个合同附件");
                    return;
                  }
                  if (files.some((f) => !f.size || f.size > 20 * 1024 * 1024)) {
                    setFileError("每个文件须大于 0 且不超过 20 MB");
                    return;
                  }
                  updateQueue([
                    ...queueRef.current,
                    ...files.map((file) => ({
                      file,
                      key: crypto.randomUUID(),
                    })),
                  ]);
                  setFileError("");
                }}
              />
            </label>
            <p className="hint">
              支持 Word、PDF、PPT、Excel、PNG/JPG、TXT；单个最大 20 MB，每批最多
              10
              个。点击保存时上传并关联此合同，之后可在「合同附件」中查看、下载或继续上传。
            </p>
            {queue.map((q) => (
              <div className="upload-result" key={q.key}>
                <span>
                  {q.file.name} · {(q.file.size / 1024).toFixed(1)} KB
                </span>
                <span className={q.error ? "error-text" : "hint"}>
                  {q.error || (q.id ? "已上传" : busy ? "等待上传…" : "待上传")}
                </span>
                {!q.id && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      updateQueue(
                        queueRef.current.filter((item) => item.key !== q.key),
                      );
                      setFileError("");
                    }}
                  >
                    移除
                  </button>
                )}
              </div>
            ))}
            {fileError && (
              <p className="error" role="alert">
                {fileError}
              </p>
            )}
          </fieldset>
          {partiallySaved && (
            <p className="hint wide" role="status">
              合同已保存；关闭表单会保留合同及已上传附件，未上传的文件需重新选择。
            </p>
          )}
        </>
      )}
    </SaveForm>
  );
}
function ProgressEditor({
  project,
  data,
  close,
  refresh,
}: {
  project: Project;
  data: WorkspaceData;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const company = data.companies.find((c) => c.id === project.companyId)!;
  const availableContracts = company.contracts.filter(
    (c) => c.projectId === project.id,
  );
  const [kind, setKind] = useState<"progress" | "contract" | "finance">(
    "progress",
  );
  const [contractId, setContractId] = useState(availableContracts[0]?.id || "");
  const [queue, setQueue] = useState<ProgressUpload[]>([]);
  const queueRef = useRef<ProgressUpload[]>([]);
  const contractVersion = useRef<number | undefined>(
    availableContracts[0]?.version,
  );
  const [fileError, setFileError] = useState("");
  const selected = availableContracts.find((c) => c.id === contractId);
  const financial = kind !== "progress";
  const updateQueue = (items: ProgressUpload[]) => {
    queueRef.current = items;
    setQueue(items);
  };
  const options = dictionaryLabels(data.dictionaries.statuses, project.status);
  const defaults: RecordData = selected
    ? { ...selected }
    : {
        name: "",
        status: "draft",
        feeType: "fixed",
        amount: "0",
        received: "0",
        invoiced: "0",
        cost: "0",
        paymentDue: "",
        terms: "",
      };
  const fields: Field[] = [
    {
      name: "status",
      label: "更新项目状态",
      type: "select",
      required: true,
      options,
      optionOrder: data.dictionaries.statuses
        .filter((d) => Object.hasOwn(options, d.id))
        .map((d) => d.id),
      hint: "关闭状态会移出未完成待办；重新打开后恢复。选项由管理员维护。",
    },
    {
      name: "content",
      label: financial ? "本次说明" : "本次进展",
      type: "textarea",
      hint: financial
        ? "可补充签约、收款、开票等说明；留空时系统生成摘要。"
        : "仅调整状态、安排跟进或上传材料时可留空，系统自动生成摘要。",
    },
    ...(financial
      ? contractValueFields.map((f) => ({
          ...f,
          name: `contract.${f.name}`,
          resetKey: contractId || "new",
        }))
      : []),
    { name: "nextAction", label: "下一步行动", type: "textarea" },
    { name: "nextFollowUp", label: "下次跟进日期", type: "date" },
  ];
  const initial: RecordData = {
    ...project,
    ...Object.fromEntries(
      Object.entries(defaults).map(([k, v]) => [`contract.${k}`, v]),
    ),
  };
  async function save(f: FormData, version: number) {
    const value: RecordData = {
      ...fieldsData(f),
      version,
      recordKind: kind,
      attachmentTarget: f.get("attachmentTarget") || "project",
    };
    if (financial)
      value.contract = {
        ...(contractId
          ? { id: contractId, version: contractVersion.current }
          : {}),
        values: {
          companyId: project.companyId,
          projectId: project.id,
          ...Object.fromEntries(
            contractValueFields.map((field) => [
              field.name,
              f.get(`contract.${field.name}`) || "",
            ]),
          ),
        },
      };
    let failed = false;
    for (const item of queueRef.current) {
      if (item.id) continue;
      const body = new FormData();
      body.set("companyId", project.companyId);
      body.set("projectId", project.id);
      body.set("kind", "material");
      body.set("key", item.key);
      body.set("file", item.file);
      try {
        const result = await api<{ id: string }>("files", {
          method: "POST",
          body,
        });
        updateQueue(
          queueRef.current.map((q) =>
            q.key === item.key ? { ...q, id: result.id, error: undefined } : q,
          ),
        );
      } catch (e) {
        failed = true;
        updateQueue(
          queueRef.current.map((q) =>
            q.key === item.key ? { ...q, error: errorText(e) } : q,
          ),
        );
      }
    }
    if (failed)
      throw new Error(
        "部分附件上传失败，本次记录尚未保存。请重试或移除失败文件；已上传的文件不会重复上传。",
      );
    value.attachmentIds = queueRef.current.map((q) => q.id);
    await api(`projects/${project.id}/progress`, {
      method: "POST",
      body: JSON.stringify(value),
    });
  }
  async function latest() {
    const current = await api<WorkspaceData>("workspace");
    const c = current.companies.find((c) => c.id === project.companyId);
    const p = c?.projects.find((p) => p.id === project.id);
    if (!p) throw new Error("项目已不存在或授权已变更，请关闭表单刷新");
    const contract = c?.contracts.find(
      (c) => c.id === contractId && c.projectId === project.id,
    );
    if (financial && contractId && !contract)
      throw new Error("合同已不存在或归属已变更，请关闭表单刷新");
    return {
      ...p,
      contractVersion: contract?.version,
      ...Object.fromEntries(
        Object.entries(contract || {}).map(([k, v]) => [`contract.${k}`, v]),
      ),
    };
  }
  return (
    <SaveForm
      title={`记录跟进 · ${project.name}`}
      initial={initial}
      fields={fields}
      close={close}
      save={save}
      latest={latest}
      onLatestAccepted={(newest) => {
        contractVersion.current = Number(newest.contractVersion) || undefined;
      }}
      onSaved={refresh}
      beforeFields={(busy) => (
        <>
          <label>
            记录类型
            <select
              value={kind}
              disabled={busy}
              onChange={(e) => setKind(e.target.value as typeof kind)}
            >
              <option value="progress">业务进展</option>
              <option value="contract">合同记录</option>
              <option value="finance">财务记录</option>
            </select>
          </label>
          {financial && (
            <label>
              关联合同 / 收费事项
              <select
                value={contractId}
                disabled={busy}
                onChange={(e) => {
                  setContractId(e.target.value);
                  contractVersion.current = availableContracts.find(
                    (c) => c.id === e.target.value,
                  )?.version;
                }}
              >
                <option value="">新建本项目合同 / 收费事项</option>
                {availableContracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {financial && (
            <p className="hint wide">
              金额填写更新后的累计值，保存后同步到财务汇总；历史保留本次修改前后的数值。仅维护本项目合同，公司级合同请在客户财务页维护。
            </p>
          )}
        </>
      )}
    >
      {(busy) => (
        <>
          <fieldset className="wide upload-area" disabled={busy}>
            <legend>附件 / 图片</legend>
            <label>
              选择图片或文件
              <input
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.txt"
                onChange={(e) => {
                  const files = [...(e.target.files || [])];
                  e.target.value = "";
                  if (files.length + queueRef.current.length > 10) {
                    setFileError("每次跟进最多 10 个附件");
                    return;
                  }
                  if (files.some((f) => !f.size || f.size > 20 * 1024 * 1024)) {
                    setFileError("每个文件须大于 0 且不超过 20 MB");
                    return;
                  }
                  updateQueue([
                    ...queueRef.current,
                    ...files.map((file) => ({
                      file,
                      key: crypto.randomUUID(),
                    })),
                  ]);
                  setFileError("");
                }}
              />
            </label>
            {financial && (
              <label>
                附件归属
                <select
                  name="attachmentTarget"
                  defaultValue={kind === "contract" ? "contract" : "project"}
                  key={kind}
                >
                  <option value="project">
                    本次跟进 / 项目材料（如收款凭证）
                  </option>
                  <option value="contract">
                    本次跟进 / 合同附件（如签署文件）
                  </option>
                </select>
              </label>
            )}
            <p className="hint">
              支持 PNG/JPG、PDF、Word、PPT、Excel、TXT；单个最大 20 MB，最多 10
              个。点击保存时上传并关联本次记录；已上传文件也保留在项目材料中。
            </p>
            {queue.map((q) => (
              <div className="upload-result" key={q.key}>
                <span>
                  {q.file.name} · {(q.file.size / 1024).toFixed(1)} KB
                </span>
                <span className={q.error ? "error-text" : "hint"}>
                  {q.error ||
                    (q.id
                      ? "已上传，待保存关联"
                      : busy
                        ? "等待上传…"
                        : "待上传")}
                </span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    updateQueue(
                      queueRef.current.filter((item) => item.key !== q.key),
                    )
                  }
                >
                  移除
                </button>
              </div>
            ))}
            {fileError && (
              <p className="error" role="alert">
                {fileError}
              </p>
            )}
          </fieldset>
          <p className="hint wide">
            记录人：{data.me.name}
            。状态、合同财务修改和附件关联一起保存，历史记录不可覆盖。
          </p>
        </>
      )}
    </SaveForm>
  );
}
export function Editor({
  edit: e,
  data,
  members,
  close,
  refresh,
}: {
  edit: Edit;
  data: WorkspaceData;
  members: MemberView[];
  close: () => void;
  refresh: () => Promise<void>;
}) {
  if (e.kind === "progress" && e.project)
    return (
      <ProgressEditor
        project={e.project}
        data={data}
        close={close}
        refresh={refresh}
      />
    );
  if (e.kind === "contract" && e.company)
    return (
      <ContractEditor
        company={e.company}
        contract={e.contract}
        admin={data.me.role === "admin"}
        close={close}
        refresh={refresh}
      />
    );
  const company = e.company,
    project = e.project,
    contract = e.contract,
    member = e.member;
  const dictionaryField = (kind: DictionaryKind, current?: string | number) => {
    const options = dictionaryLabels(data.dictionaries[kind], current);
    return {
      options,
      optionOrder: data.dictionaries[kind]
        .filter((d) => Object.hasOwn(options, d.id))
        .map((d) => d.id),
    };
  };
  const defaultValue = (kind: DictionaryKind, preferred: string) => {
    const options = data.dictionaries[kind].filter(
      (d) => d.enabled && (kind !== "statuses" || !d.closed),
    );
    return options.find((d) => d.id === preferred)?.id || options[0].id;
  };
  let title = "",
    initial: RecordData = {},
    fields: Field[] = [],
    children: ReactNode,
    endpoint = "",
    id: string | undefined;
  const admin = data.me.role === "admin";
  if (e.kind === "company") {
    title = company ? "编辑客户档案" : "新建客户档案";
    initial = company
      ? {
          ...company,
          extraParticipants: company.participants
            .filter((p) => !p.memberId)
            .map((p) => p.name)
            .join("\n"),
        }
      : {
          entityType: "company",
          track: defaultValue("tracks", "unclassified"),
          serviceLevel: Number(defaultValue("levels", "0")),
        };
    endpoint = "companies";
    id = company?.id;
    fields = [
      { name: "name", label: "公司 / 团队名称", required: true },
      {
        name: "entityType",
        label: "主体类型",
        type: "select",
        options: { company: "公司", team: "团队" },
      },
      {
        name: "track",
        label: "所属赛道",
        type: "select",
        ...dictionaryField("tracks", company?.track),
      },
      {
        name: "serviceLevel",
        label: "公司服务等级",
        type: "select",
        ...dictionaryField("levels", company?.serviceLevel),
      },
      { name: "industry", label: "行业 / 领域" },
      { name: "contact", label: "联系人" },
      { name: "phone", label: "联系方式" },
      { name: "focus", label: "关注要点（仅管理员）", type: "textarea" },
      { name: "notes", label: "备注（仅管理员）", type: "textarea" },
      {
        name: "extraParticipants",
        label: "其他参与同事",
        type: "textarea",
        hint: "每行一人；未关联账号的同事不会收到自动站内提醒。",
      },
    ];
    children = (
      <fieldset className="wide">
        <legend>关联参与成员（至少选择或填写一人）</legend>
        <p className="hint">
          提醒发给所有有关项目授权的参与成员；参与关系不会自动授予项目权限。
        </p>
        <div className="checks">
          {members
            .filter((m) => m.status === "active")
            .map((m) => (
              <label key={m.id}>
                <input
                  type="checkbox"
                  name="participantIds"
                  value={m.id}
                  defaultChecked={company?.participants.some(
                    (p) => p.memberId === m.id,
                  )}
                />
                {m.name} · {m.email}
              </label>
            ))}
        </div>
      </fieldset>
    );
  } else if (e.kind === "classification") {
    title = "调整赛道与客户等级";
    initial = { ...company };
    id = company?.id;
    endpoint = "companies";
    fields = [
      {
        name: "track",
        label: "赛道",
        type: "select",
        ...dictionaryField("tracks", company?.track),
      },
      {
        name: "serviceLevel",
        label: "公司服务等级",
        type: "select",
        ...dictionaryField("levels", company?.serviceLevel),
        hint: "等级名称与优先级由管理员在系统设置中维护。",
      },
    ];
  } else if (e.kind === "project") {
    title = project ? "编辑项目" : "新建独立项目";
    initial = project
      ? {
          ...project,
          ownerMemberId:
            admin && !project.ownerAvailable ? "" : project.ownerMemberId || "",
        }
      : {
          companyId: company?.id || data.companies[0]?.id,
          category: defaultValue("categories", "other"),
          status: defaultValue("statuses", "not_started"),
          ownerMemberId: data.me.id,
        };
    id = project?.id;
    endpoint = "projects";
    fields = [
      ...(!company && !project
        ? [
            {
              name: "companyId",
              label: "所属客户",
              type: "select" as const,
              options: Object.fromEntries(
                data.companies.map((c) => [c.id, c.name]),
              ),
              required: true,
            },
          ]
        : []),
      { name: "name", label: "项目名称", required: true },
      {
        name: "description",
        label: "项目简介（选填）",
        type: "textarea",
        max: 10000,
      },
      {
        name: "category",
        label: "服务品类",
        type: "select",
        ...dictionaryField("categories", project?.category),
      },
      {
        name: "policySubcategoryId",
        label: "政策子类别",
        type: "select",
        options: {
          "": "暂不选择",
          ...dictionaryLabels(
            data.dictionaries.policySubcategories,
            project?.policySubcategoryId || undefined,
          ),
        },
        showWhen: { name: "category", value: "policy" },
        hint: "子类别由管理员在系统设置中维护。",
      },
      {
        name: "status",
        label: "项目状态",
        type: "select",
        ...dictionaryField("statuses", project?.status),
      },
      {
        name: "ownerMemberId",
        label: "跟进人",
        type: "select",
        required: admin,
        disabled: !admin,
        options: {
          "":
            project && !project.ownerAvailable
              ? `原跟进人：${project.ownerName || "未填写"}（请确认成员）`
              : "请选择跟进成员",
          ...Object.fromEntries(
            members
              .filter((m) => m.status === "active" && m.role !== "viewer")
              .map((m) => [m.id, `${m.name} · ${m.email}`]),
          ),
          ...(!admin &&
          project?.ownerMemberId &&
          !members.some(
            (m) =>
              m.id === project.ownerMemberId &&
              m.status === "active" &&
              m.role !== "viewer",
          )
            ? {
                [project.ownerMemberId]: `${project.ownerName}${admin ? "（不可用，请重新选择）" : ""}`,
              }
            : {}),
        },
        hint: admin
          ? "选择启用的管理员或项目负责人，保存后授予该项目编辑权限并接收跟进提醒。转派后原成员的授权可在成员与权限中调整。"
          : "跟进人由管理员指定；需要转派请联系管理员。",
      },
      { name: "latestProgress", label: "当前情况", type: "textarea" },
      { name: "nextAction", label: "下一步行动", type: "textarea" },
      { name: "nextFollowUp", label: "下次跟进日期", type: "date" },
    ];
  } else {
    title = member ? "编辑成员与项目授权" : "创建内部成员";
    endpoint = "members";
    id = member?.id;
    initial = member ? { ...member } : { role: "viewer", status: "active" };
    fields = [
      { name: "name", label: "姓名", required: true, max: 100 },
      { name: "email", label: "邮箱", required: true, type: "email", max: 254 },
      { name: "role", label: "角色", type: "select", options: roles },
      {
        name: "status",
        label: "账号状态",
        type: "select",
        options: { active: "启用", disabled: "停用" },
      },
      {
        name: "password",
        label: member ? "重置密码（留空保留）" : "初始密码（至少 12 位）",
        type: "password",
        required: !member,
        hint: "创建或重置后，成员首次登录需修改密码。",
      },
      { name: "emailNotifications", label: "接收邮件提醒", type: "checkbox" },
      {
        name: "webhookUrl",
        label: member?.hasWebhook
          ? "企业微信 webhook（已设置；留空保留）"
          : "企业微信 webhook",
        hint: "机器人只发送通用提示，不包含客户资料。",
        max: 500,
      },
      { name: "clearWebhook", label: "清除已保存的 webhook", type: "checkbox" },
    ];
    children = (
      <fieldset className="wide">
        <legend>明确分配项目权限</legend>
        <p className="hint">
          管理员可访问全部项目；其他角色仅可访问勾选项目。成员停用或授权调整立即生效。
        </p>
        {data.companies.map((c) => (
          <div className="grant-group" key={c.id}>
            <strong>{c.name}</strong>
            <div className="checks">
              {c.projects.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    name="projectIds"
                    value={p.id}
                    defaultChecked={member?.projectIds.includes(p.id)}
                  />
                  {p.name}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
    );
  }
  async function save(f: FormData, version: number) {
    const value: RecordData = { ...fieldsData(f), version };
    if (e.kind === "company") {
      const ids = f.getAll("participantIds").map(String);
      value.participants = [
        ...ids.map((id) => ({
          name: members.find((m) => m.id === id)!.name,
          memberId: id,
        })),
        ...string(f, "extraParticipants")
          .split("\n")
          .map((v) => v.trim())
          .filter(Boolean)
          .map((name) => ({ name, memberId: null })),
      ];
      value.serviceLevel = Number(f.get("serviceLevel"));
    }
    if (e.kind === "classification")
      value.serviceLevel = Number(f.get("serviceLevel"));
    if (e.kind === "project") {
      value.companyId = project?.companyId || company?.id || f.get("companyId");
      value.policySubcategoryId =
        value.category === "policy"
          ? f.get("policySubcategoryId") || null
          : null;
    }
    if (e.kind === "contract") {
      value.companyId = company?.id;
      value.projectId = f.get("projectId") || null;
    }
    if (e.kind === "member") {
      value.projectIds = f.getAll("projectIds");
      value.emailNotifications = f.has("emailNotifications");
      if (!f.get("password")) delete value.password;
      if (f.has("clearWebhook")) value.webhookUrl = "";
      else if (!f.get("webhookUrl")) delete value.webhookUrl;
    }
    await api(
      endpoint +
        (id ? `/${id}` : "") +
        (e.kind === "classification" ? "/classification" : ""),
      { method: id ? "PATCH" : "POST", body: JSON.stringify(value) },
    );
  }
  async function latest() {
    if (e.kind === "member") {
      const all = await api<MemberView[]>("members");
      const latest = all.find((m) => m.id === member?.id);
      if (!latest) throw new Error("成员已不存在");
      return {
        ...latest,
        latestProjectNames:
          latest.role === "admin"
            ? "全部项目"
            : data.companies
                .flatMap((c) => c.projects)
                .filter((p) => latest.projectIds.includes(p.id))
                .map((p) => p.name)
                .join("、") || "无",
      };
    }
    const current = await api<WorkspaceData>("workspace");
    const c = current.companies.find(
      (c) =>
        c.id === company?.id || c.projects.some((p) => p.id === project?.id),
    );
    const target =
      e.kind === "project" || e.kind === "progress"
        ? c?.projects.find((p) => p.id === project?.id)
        : e.kind === "contract"
          ? c?.contracts.find((k) => k.id === contract?.id)
          : c;
    if (!target) throw new Error("记录已不存在或授权已变更，请关闭表单刷新");
    return { ...target };
  }
  return (
    <SaveForm
      title={title}
      initial={initial}
      fields={fields}
      close={close}
      save={save}
      latest={latest}
      onSaved={refresh}
    >
      {children}
    </SaveForm>
  );
}

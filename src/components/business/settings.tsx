"use client";
import { useCallback, useEffect, useState } from "react";
import type { NotificationConfig, MemberView } from "@/features/shared/types";
import { DictionaryPanel } from "./dictionaries";
import type { Dictionaries } from "@/features/shared/catalog";
import { SaveForm } from "./forms";
import { api, dateTime, errorText } from "./client";
type Delivery = {
  id: string;
  name: string;
  channel: string;
  status: string;
  attempts: number;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
};
export function SettingsPanel({
  dictionaries,
  refresh,
}: {
  dictionaries: Dictionaries;
  refresh: () => Promise<void>;
}) {
  const [tab, setTab] = useState("dictionaries");
  return (
    <>
      <div className="tabs" role="tablist" aria-label="系统设置">
        <button
          role="tab"
          aria-selected={tab === "dictionaries"}
          className={tab === "dictionaries" ? "active" : ""}
          onClick={() => setTab("dictionaries")}
        >
          业务字典
        </button>
        <button
          role="tab"
          aria-selected={tab === "reminders"}
          className={tab === "reminders" ? "active" : ""}
          onClick={() => setTab("reminders")}
        >
          自动提醒
        </button>
      </div>
      {tab === "dictionaries" ? (
        <DictionaryPanel dictionaries={dictionaries} refresh={refresh} />
      ) : (
        <ReminderSettingsPanel />
      )}
    </>
  );
}

export function ReminderSettingsPanel() {
  const [config, setConfig] = useState<NotificationConfig | null>(null),
    [deliveries, setDeliveries] = useState<Delivery[]>([]),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0),
    [saved, setSaved] = useState(false);
  const load = useCallback(async () => {
    try {
      const [c, d] = await Promise.all([
        api<NotificationConfig>("notification-settings"),
        api<Delivery[]>("deliveries"),
      ]);
      setConfig(c);
      setDeliveries(d);
      setError("");
    } catch (e) {
      setConfig(null);
      setDeliveries([]);
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  const initial = config
    ? {
        ...config,
        nextRunAt: new Date(new Date(config.nextRunAt).getTime() + 8 * 3600000)
          .toISOString()
          .slice(0, 16),
      }
    : {};
  return (
    <>
      {saved && (
        <p className="notice" role="status">
          提醒设置已保存
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {config && (
        <SaveForm
          key={revision}
          title="自动进度提醒"
          initial={initial}
          fields={[
            { name: "enabled", label: "启用自动站内提醒", type: "checkbox" },
            {
              name: "intervalDays",
              label: "提醒周期（天）",
              type: "number",
              step: "1",
              min: 1,
              required: true,
            },
            {
              name: "nextRunAt",
              label: "下次执行时间（北京时间）",
              type: "datetime-local",
              required: true,
            },
            { name: "emailEnabled", label: "启用邮件渠道", type: "checkbox" },
            { name: "smtpHost", label: "SMTP 主机" },
            {
              name: "smtpPort",
              label: "SMTP 端口",
              type: "number",
              step: "1",
              required: true,
            },
            {
              name: "smtpSecure",
              label: "SMTP 使用直接 TLS（通常为 465）",
              type: "checkbox",
            },
            { name: "smtpUser", label: "SMTP 账号" },
            {
              name: "smtpPassword",
              label: config.hasSmtpPassword
                ? "SMTP 密码（已设置，留空保留）"
                : "SMTP 密码",
              type: "password",
              max: 500,
            },
            { name: "smtpFrom", label: "发件邮箱", type: "email" },
            {
              name: "webhookEnabled",
              label: "启用企业微信渠道",
              type: "checkbox",
            },
          ]}
          save={async (f, version) => {
            const value = {
              ...Object.fromEntries(f),
              version,
              enabled: f.has("enabled"),
              emailEnabled: f.has("emailEnabled"),
              smtpSecure: f.has("smtpSecure"),
              webhookEnabled: f.has("webhookEnabled"),
              intervalDays: Number(f.get("intervalDays")),
              smtpPort: Number(f.get("smtpPort")),
              nextRunAt: new Date(
                String(f.get("nextRunAt")) + "+08:00",
              ).toISOString(),
            };
            await api("notification-settings", {
              method: "PUT",
              body: JSON.stringify(value),
            });
          }}
          latest={async () => ({
            ...(await api<NotificationConfig>("notification-settings")),
          })}
          onSaved={async () => {
            await load();
            setRevision((r) => r + 1);
            setSaved(true);
          }}
        >
          <p className="hint wide">
            默认每 3
            天为有项目授权的跟进成员和全部参与同事生成站内提醒。后台任务随应用启动运行，无需打开网页。邮件和企业微信需同时启用全局渠道与成员接收配置；企业微信仅发送通用提示。
          </p>
        </SaveForm>
      )}
      <section className="panel">
        <div className="panel-heading">
          <h2>最近通知投递</h2>
          <button className="btn" onClick={load}>
            刷新
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>接收人</th>
                <th>渠道</th>
                <th>状态</th>
                <th>尝试次数</th>
                <th>时间</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>
                    {{ inapp: "站内", email: "邮件", webhook: "企业微信" }[
                      d.channel
                    ] || d.channel}
                  </td>
                  <td>
                    {{
                      pending: "待发送",
                      sent: "已发送",
                      retry: "等待重试",
                      failed: "失败",
                      cancelled: "已取消",
                    }[d.status] || d.status}
                  </td>
                  <td>{d.attempts}</td>
                  <td>{dateTime(d.sentAt || d.createdAt)}</td>
                  <td>{d.error || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!deliveries.length && <p className="empty-copy">暂无投递记录</p>}
        </div>
      </section>
    </>
  );
}

export function PreferencesPanel({
  me,
  refresh,
}: {
  me: MemberView;
  refresh: () => Promise<void>;
}) {
  return (
    <SaveForm
      title="个人接收渠道"
      initial={{ ...me }}
      fields={[
        { name: "emailNotifications", label: "接收邮件提醒", type: "checkbox" },
        {
          name: "webhookUrl",
          label: me.hasWebhook
            ? "企业微信 webhook（已设置，留空保留）"
            : "企业微信 webhook",
          max: 500,
        },
        {
          name: "clearWebhook",
          label: "清除已保存的 webhook",
          type: "checkbox",
        },
      ]}
      save={async (f, version) => {
        await api("preferences", {
          method: "PUT",
          body: JSON.stringify({
            version,
            emailNotifications: f.has("emailNotifications"),
            ...(f.has("clearWebhook")
              ? { webhookUrl: "" }
              : f.get("webhookUrl")
                ? { webhookUrl: f.get("webhookUrl") }
                : {}),
          }),
        });
      }}
      latest={async () => ({ ...(await api<MemberView>("me")) })}
      onSaved={refresh}
    >
      <p className="hint wide">
        站内提醒默认启用。其他渠道需要管理员在「系统设置 →
        自动提醒」中开通。企业微信机器人仅发送通用提示，不包含客户信息。
      </p>
    </SaveForm>
  );
}

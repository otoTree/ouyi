"use client";
import { useState, type FormEvent } from "react";
import { api, errorText } from "./client";
export function AuthForm({ change = false }: { change?: boolean }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      if (change) {
        if (f.get("password") !== f.get("confirm"))
          throw new Error("两次新密码输入不一致");
        await api("auth/password", {
          method: "POST",
          body: JSON.stringify({
            currentPassword: f.get("currentPassword"),
            password: f.get("password"),
          }),
        });
        window.location.replace("/login?changed=1");
      } else {
        const data = await api<{ mustChangePassword: boolean }>("auth/login", {
          method: "POST",
          body: JSON.stringify(Object.fromEntries(f)),
        });
        window.location.replace(
          data.mustChangePassword ? "/account/password" : "/",
        );
      }
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-brand">
        <span className="brand-mark">耦</span>
        <h1>耦一咨询工作台</h1>
        <p>客户、项目与团队协作，从同一份记录开始。</p>
      </div>
      <form className="auth-card" onSubmit={submit}>
        <p className="eyebrow">OUYI · TEAM WORKSPACE</p>
        <h2>{change ? "设置新的登录密码" : "登录团队工作空间"}</h2>
        <p className="hint">
          {change
            ? "首次登录需更换初始密码。修改后请重新登录。"
            : "仅向已获授权的团队成员开放。"}
        </p>
        {change ? (
          <>
            <label>
              当前密码
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                maxLength={200}
              />
            </label>
            <label>
              新密码
              <input
                name="password"
                type="password"
                minLength={12}
                maxLength={200}
                required
                autoComplete="new-password"
              />
            </label>
            <label>
              再次输入新密码
              <input
                name="confirm"
                type="password"
                minLength={12}
                maxLength={200}
                required
                autoComplete="new-password"
              />
            </label>
          </>
        ) : (
          <>
            <label>
              邮箱
              <input
                name="email"
                type="email"
                required
                autoComplete="username"
                placeholder="请输入工作邮箱"
                maxLength={254}
              />
            </label>
            <label>
              密码
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={200}
                placeholder="请输入登录密码"
              />
            </label>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? "正在处理…" : change ? "更新密码并重新登录" : "登录工作台"}
        </button>
        {change && (
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await api("auth/logout", { method: "POST" });
              window.location.replace("/login");
            }}
          >
            退出登录
          </button>
        )}
        <p className="hint">账号或密码问题请联系管理员</p>
      </form>
      <p className="auth-footer">杭州耦一智能科技有限公司 · 内部协作系统</p>
    </main>
  );
}

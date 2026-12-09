"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight,
  Building2,
  Files,
  Settings,
  LayoutDashboard,
  ListTodo,
  Menu,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { MemberView } from "@/features/shared/types";
import { roles } from "@/features/shared/catalog";
import { api } from "./business/client";
import { useWorkspaceStore } from "@/stores/workspace";

const navigation = [
  { href: "/", title: "工作台概览", icon: LayoutDashboard },
  { href: "/workspace/companies", title: "客户档案", icon: Building2 },
  { href: "/workspace/todos", title: "待办与提醒", icon: ListTodo },
  { href: "/workspace/finance", title: "财务情况", icon: Wallet },
  { href: "/workspace/files", title: "文件中心", icon: Files },
  { href: "/workspace/members", title: "成员与权限", icon: Users },
  { href: "/workspace/settings", title: "系统设置", icon: Settings },
];

export function WorkspaceShell({
  children,
  me,
}: {
  children: React.ReactNode;
  me?: MemberView;
}) {
  const pathname = usePathname();
  const activeItem = navigation.find(
    (item) =>
      pathname === item.href ||
      (item.href !== "/" && pathname.startsWith(`${item.href}/`)),
  );
  const open = useWorkspaceStore((s) => s.mobileNavigationOpen);
  const setOpen = useWorkspaceStore((s) => s.setMobileNavigationOpen);
  return (
    <div className="workspace">
      {open && (
        <button
          className="scrim"
          aria-label="收起导航"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        id="workspace-sidebar"
        className={`sidebar ${open ? "is-open" : ""}`}
      >
        <Link href="/" className="brand" onClick={() => setOpen(false)}>
          <span className="brand-mark">耦</span>
          <span>
            <strong>耦一咨询</strong>
            <small>OUYI CONSULTING</small>
          </span>
        </Link>
        <button
          className="mobile-close icon-button"
          aria-label="关闭导航"
          onClick={() => setOpen(false)}
        >
          <X size={20} />
        </button>
        <div className="nav-label">团队工作空间</div>
        <nav aria-label="主导航">
          {navigation
            .filter(
              (n) =>
                me?.role === "admin" ||
                !["/workspace/members", "/workspace/settings"].includes(n.href),
            )
            .map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`nav-item ${activeItem === item ? "active" : ""}`}
                aria-current={activeItem === item ? "page" : undefined}
              >
                <item.icon size={19} strokeWidth={1.7} />
                {item.title}
                {activeItem === item && <span className="nav-dot" />}
              </Link>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <ShieldCheck size={20} />
          <p>
            团队内部协作<small>资料集中维护 · 按项目授权</small>
          </p>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-toggle icon-button"
              aria-label="打开导航"
              aria-expanded={open}
              aria-controls="workspace-sidebar"
              onClick={() => setOpen(true)}
            >
              <Menu size={21} />
            </button>
            <span>工作空间</span>
            <span className="divider">/</span>
            <strong>{activeItem?.title || "工作台"}</strong>
          </div>
          <div className="topbar-right">
            {me && (
              <>
                <span className="user-name">
                  {me.name}
                  <small>{roles[me.role]}</small>
                </span>
                <Link
                  href="/workspace/todos?tab=reminders"
                  className="text-button"
                >
                  站内提醒
                </Link>
                {!me.isRoot && (
                  <Link href="/account/password" className="text-button">
                    修改密码
                  </Link>
                )}
                <button
                  className="text-button plain"
                  onClick={async () => {
                    await api("auth/logout", { method: "POST" });
                    window.location.replace("/login");
                  }}
                >
                  退出
                </button>
              </>
            )}
            <span className="avatar">{me?.name.slice(0, 1) || "耦"}</span>
          </div>
        </header>
        <main className="page">{children}</main>
        <footer className="footer">
          <span>杭州耦一智能科技有限公司</span>
          <span>
            让每一次跟进都有迹可循 <ArrowUpRight size={13} />
          </span>
        </footer>
      </div>
    </div>
  );
}

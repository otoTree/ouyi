import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "耦一咨询 · 团队工作台", template: "%s · 耦一咨询" },
  description: "耦一咨询内部客户与项目管理工作台",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

import { pageMember } from "@/server/auth";
import { AuthForm } from "@/components/business/auth-form";
import { redirect } from "next/navigation";
export default async function PasswordPage() {
  const m = await pageMember();
  if (m.authSubject === "environment-admin") redirect("/");
  return <AuthForm change />;
}

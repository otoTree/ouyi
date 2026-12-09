import { pageMember } from "@/server/auth";
import { redirect } from "next/navigation";
import { BusinessApp } from "@/components/business/app";
export default async function Home() {
  const member = await pageMember();
  if (member.mustChangePassword) redirect("/account/password");
  return <BusinessApp module="dashboard" />;
}

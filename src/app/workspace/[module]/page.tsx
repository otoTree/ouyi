import { pageMember } from "@/server/auth";
import { redirect, notFound } from "next/navigation";
import { BusinessApp } from "@/components/business/app";
export default async function ModulePage({
  params,
  searchParams,
}: {
  params: Promise<{ module: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const member = await pageMember();
  if (member.mustChangePassword) redirect("/account/password");
  const { module } = await params;
  if (module === "projects") {
    const query = new URLSearchParams();
    const filters = await searchParams;
    for (const key of [
      "q",
      "track",
      "level",
      "category",
      "policySubcategoryId",
      "status",
    ]) {
      const value = filters[key];
      if (typeof value === "string") query.set(key, value);
    }
    redirect(`/workspace/companies${query.size ? `?${query}` : ""}`);
  }
  if (
    !["companies", "todos", "finance", "files", "members", "settings"].includes(
      module,
    )
  )
    notFound();
  if (["members", "settings"].includes(module) && member.role !== "admin")
    redirect("/");
  return <BusinessApp key={module} module={module} />;
}

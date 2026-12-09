import { pageMember } from "@/server/auth";
import { redirect, notFound } from "next/navigation";
import { BusinessApp } from "@/components/business/app";
import { idSchema } from "@/features/shared/validation";
export default async function CompanyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const member = await pageMember();
  if (member.mustChangePassword) redirect("/account/password");
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  return <BusinessApp key={id} module="detail" companyId={id} />;
}

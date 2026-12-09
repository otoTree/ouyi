import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveMember } from "./context";
import { AppError } from "./errors";
export async function requireMember() {
  return resolveMember((await cookies()).get("ouyi_session")?.value);
}
export async function pageMember() {
  try {
    return await requireMember();
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/login");
    throw error;
  }
}

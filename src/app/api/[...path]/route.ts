import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { members, projectGrants, auditLogs } from "@/db/schema";
import { authenticated, requireAdmin } from "@/server/context";
import { memberView, workspace } from "@/server/workspace";
import { login, logout, changePassword } from "@/server/login";
import {
  saveCompany,
  saveProject,
  addProgress,
  saveContract,
  saveMember,
  saveSettings,
  savePreferences,
} from "@/server/mutations";
import {
  listFiles,
  uploadFile,
  downloadFile,
  searchFiles,
  updateTemplate,
  templateMetadata,
} from "@/server/files";
import {
  listReminders,
  readReminder,
  reminderSettings,
  deliveryHistory,
} from "@/server/reminders";
import { idSchema } from "@/features/shared/validation";
import {
  exportCsv,
  emptyFilters,
  type Filters,
} from "@/features/shared/export";
import { loadDictionaries, saveDictionary } from "@/server/dictionaries";
import { AppError } from "@/server/errors";
import { getEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function jsonBody(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    throw new AppError(415, "请使用 JSON 格式");
  const reader = req.body?.getReader();
  if (!reader) throw new AppError(400, "缺少请求内容");
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 512000) {
      await reader.cancel();
      throw new AppError(413, "请求内容过大");
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(400, "请求内容无法解析");
  }
}
function cookie(response: NextResponse, token: string) {
  response.cookies.set("ouyi_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure:
      getEnv().SESSION_SECURE === "true" ||
      (getEnv().SESSION_SECURE !== "false" &&
        process.env.NODE_ENV === "production"),
    path: "/",
    maxAge: token ? 8 * 3600 : 0,
  });
  return response;
}
async function handle(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await ctx.params).path,
      [resource, rawId, sub] = path,
      method = req.method;
    const token = req.cookies.get("ouyi_session")?.value;
    if (method !== "GET") {
      // Compare to the incoming Host so reverse-proxied deployments work as well.
      const origin = req.headers.get("origin");
      if (
        !origin ||
        new URL(origin).host !== req.headers.get("host") ||
        req.headers.get("sec-fetch-site") === "cross-site"
      )
        throw new AppError(403, "请求来源无效，请刷新页面后重试");
    }
    const ok = (value: unknown) =>
      NextResponse.json(value, {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    if (resource === "auth" && path.length === 2 && method === "POST") {
      if (rawId === "login") {
        const result = await login(await jsonBody(req));
        return cookie(
          ok({ ok: true, mustChangePassword: result.mustChangePassword }),
          result.token,
        );
      }
      if (rawId === "logout") {
        await logout(token);
        return cookie(ok({ ok: true }), "");
      }
      if (rawId === "password") {
        const result = await changePassword(token, await jsonBody(req));
        return cookie(ok(result), "");
      }
    }
    if (resource === "me" && path.length === 1 && method === "GET")
      return ok(
        await authenticated(
          token,
          async (_db, member) => memberView(member),
          true,
        ),
      );
    if (resource === "preferences" && path.length === 1 && method === "PUT")
      return ok(await savePreferences(token, await jsonBody(req)));
    if (resource === "workspace" && path.length === 1 && method === "GET")
      return ok(
        await authenticated(token, (db, member) => workspace(member, db)),
      );
    if (resource === "dictionaries") {
      if (path.length === 1 && method === "GET")
        return ok(await authenticated(token, (db) => loadDictionaries(db)));
      if (path.length === 2 && method === "POST")
        return ok(await saveDictionary(token, rawId, await jsonBody(req)));
      if (path.length === 3 && method === "PATCH")
        return ok(await saveDictionary(token, rawId, await jsonBody(req), sub));
    }
    if (resource === "companies") {
      if (path.length === 1 && method === "POST")
        return ok(await saveCompany(token, await jsonBody(req)));
      if (path.length === 2 && method === "PATCH")
        return ok(
          await saveCompany(token, await jsonBody(req), idSchema.parse(rawId)),
        );
      if (path.length === 3 && sub === "classification" && method === "PATCH")
        return ok(
          await saveCompany(
            token,
            await jsonBody(req),
            idSchema.parse(rawId),
            true,
          ),
        );
    }
    if (resource === "projects") {
      if (path.length === 1 && method === "POST")
        return ok(await saveProject(token, await jsonBody(req)));
      if (path.length === 2 && method === "PATCH")
        return ok(
          await saveProject(token, await jsonBody(req), idSchema.parse(rawId)),
        );
      if (path.length === 3 && sub === "progress" && method === "POST")
        return ok(
          await addProgress(token, idSchema.parse(rawId), await jsonBody(req)),
        );
    }
    if (resource === "contracts") {
      if (path.length === 1 && method === "POST")
        return ok(await saveContract(token, await jsonBody(req)));
      if (path.length === 2 && method === "PATCH")
        return ok(
          await saveContract(token, await jsonBody(req), idSchema.parse(rawId)),
        );
    }
    if (resource === "members") {
      if (path.length === 1 && method === "GET")
        return ok(
          await authenticated(token, async (db, member) => {
            requireAdmin(member);
            const ms = await db
              .select()
              .from(members)
              .orderBy(members.createdAt);
            const grants = await db.select().from(projectGrants);
            return ms.map((m) =>
              memberView(
                m,
                grants
                  .filter((g) => g.memberId === m.id)
                  .map((g) => g.projectId),
              ),
            );
          }),
        );
      if (path.length === 1 && method === "POST")
        return ok(await saveMember(token, await jsonBody(req)));
      if (path.length === 2 && method === "PATCH")
        return ok(
          await saveMember(token, await jsonBody(req), idSchema.parse(rawId)),
        );
    }
    if (resource === "audits" && path.length === 1 && method === "GET")
      return ok(
        await authenticated(token, async (db, member) => {
          requireAdmin(member);
          return db
            .select({
              id: auditLogs.id,
              action: auditLogs.action,
              entityType: auditLogs.entityType,
              entityId: auditLogs.entityId,
              createdAt: auditLogs.createdAt,
              actor: members.name,
            })
            .from(auditLogs)
            .leftJoin(members, eq(members.id, auditLogs.actorId))
            .orderBy(desc(auditLogs.createdAt))
            .limit(200);
        }),
      );
    if (
      resource === "files" &&
      rawId === "search" &&
      path.length === 2 &&
      method === "GET"
    )
      return ok(
        await searchFiles(token, Object.fromEntries(req.nextUrl.searchParams)),
      );
    if (resource === "templates") {
      if (path.length === 3 && sub === "metadata" && method === "GET")
        return ok(await templateMetadata(token, idSchema.parse(rawId)));
      if (path.length === 1 && method === "GET")
        return ok(
          await searchFiles(token, {
            ...Object.fromEntries(req.nextUrl.searchParams),
            kind: "template",
          }),
        );
      if (path.length === 1 && method === "POST")
        return ok(await uploadFile(token, req, true));
      if (path.length === 2 && method === "PATCH")
        return ok(
          await updateTemplate(
            token,
            idSchema.parse(rawId),
            await jsonBody(req),
          ),
        );
      if (path.length === 2 && method === "DELETE")
        return ok(
          await updateTemplate(
            token,
            idSchema.parse(rawId),
            await jsonBody(req),
            true,
          ),
        );
      if (path.length === 2 && method === "GET")
        return await downloadFile(
          token,
          idSchema.parse(rawId),
          req.nextUrl.searchParams.get("preview") === "1",
          true,
        );
    }
    if (resource === "files") {
      if (path.length === 1 && method === "GET")
        return ok(
          await listFiles(
            token,
            idSchema.parse(req.nextUrl.searchParams.get("companyId")),
            z
              .enum(["material", "contract"])
              .parse(req.nextUrl.searchParams.get("kind")),
            req.nextUrl.searchParams.get("contractId")
              ? idSchema.parse(req.nextUrl.searchParams.get("contractId"))
              : null,
          ),
        );
      if (path.length === 1 && method === "POST")
        return ok(await uploadFile(token, req));
      if (path.length === 2 && method === "GET")
        return await downloadFile(
          token,
          idSchema.parse(rawId),
          req.nextUrl.searchParams.get("preview") === "1",
        );
    }
    if (resource === "notifications") {
      if (path.length === 1 && method === "GET")
        return ok(await listReminders(token));
      if (path.length === 2 && method === "PATCH")
        return ok(await readReminder(token, idSchema.parse(rawId)));
    }
    if (resource === "notification-settings" && path.length === 1) {
      if (method === "GET") return ok(await reminderSettings(token));
      if (method === "PUT")
        return ok(await saveSettings(token, await jsonBody(req)));
    }
    if (resource === "deliveries" && path.length === 1 && method === "GET")
      return ok(await deliveryHistory(token));
    if (resource === "export" && path.length === 1 && method === "GET") {
      const kind = z
        .enum(["companies", "projects", "summary", "open"])
        .parse(req.nextUrl.searchParams.get("kind"));
      const f = Object.fromEntries(
        Object.keys(emptyFilters).map((k) => [
          k,
          (req.nextUrl.searchParams.get(k) || "").slice(0, 200),
        ]),
      ) as Filters;
      if (kind === "open") f.status = "open";
      const csv = await authenticated(token, async (db, member) => {
        const data = await workspace(member, db);
        return exportCsv(
          data.companies,
          kind,
          f,
          data.scope,
          data.dictionaries,
        );
      });
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="ouyi-${kind}.csv"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    throw new AppError(404, "接口不存在");
  } catch (error) {
    let status = 500,
      message = "操作失败，请稍后重试；已填写内容可保留";
    if (error instanceof AppError) {
      status = error.status;
      message = error.message;
    } else if (error instanceof z.ZodError) {
      status = 400;
      message = error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("；");
    } else {
      const dbError = error as { code?: string; cause?: { code?: string } };
      const code = dbError.code || dbError.cause?.code;
      if (code === "23505") {
        status = 409;
        message = "记录已存在，请核对邮箱或刷新最新数据";
      } else if (
        ["40001", "40P01", "ECONNREFUSED", "ETIMEDOUT"].includes(code || "")
      ) {
        status = 503;
        message = "服务暂忙，请保留输入稍后重试";
      }
      console.error("[业务接口]", { status, code: code || "internal_error" });
    }
    return NextResponse.json(
      { error: message },
      { status, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
export {
  handle as GET,
  handle as POST,
  handle as PATCH,
  handle as PUT,
  handle as DELETE,
};

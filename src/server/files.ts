import { randomUUID, createHash } from "node:crypto";
import { and, eq, desc, sql, isNull } from "drizzle-orm";
import {
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import {
  attachments,
  contracts,
  projects,
  companies,
  members,
  uploadReceipts,
  templateFiles,
  templateUploadReceipts,
} from "../db/schema";
import type { Executor } from "../db/connection";
import { createStorageClient } from "../lib/storage";
import { getEnv } from "../lib/env";
import {
  authenticated,
  projectAccess,
  requireAdmin,
  requireEditor,
  resolveMember,
  audit,
  type Member,
} from "./context";
import { AppError, conflict } from "./errors";
import { versionSchema } from "../features/shared/validation";
import type { FileSearchPage } from "../features/shared/types";
import { z } from "zod";

export const FILE_LIMIT = 20 * 1024 * 1024;
export const fileMime: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  txt: "text/plain",
};
export function validateFileName(value: string) {
  const name = value.normalize("NFC").trim(),
    ext = name.split(".").pop()?.toLowerCase() || "",
    mime = fileMime[ext];
  if (!name || name.length > 180 || /[\/\\\u0000-\u001f\u007f]/.test(name))
    throw new AppError(400, "文件名称无效或过长");
  if (!mime)
    throw new AppError(400, "支持 Word、PDF、PPT、Excel、PNG/JPG 和 TXT");
  return { name, mime };
}
export async function validateFile(file: File) {
  const { name, mime } = validateFileName(file.name),
    ext = name.split(".").pop()!.toLowerCase();
  if (!file.size || file.size > FILE_LIMIT)
    throw new AppError(413, "文件必须大于 0 且不超过 20 MB");
  const bytes = new Uint8Array(await file.arrayBuffer()),
    starts = (v: number[]) => v.every((b, i) => bytes[i] === b);
  if (
    (ext === "pdf" && !starts([37, 80, 68, 70, 45])) ||
    (["docx", "xlsx", "pptx"].includes(ext) && !starts([80, 75, 3, 4])) ||
    (["doc", "ppt", "xls"].includes(ext) &&
      !starts([208, 207, 17, 224, 161, 177, 26, 225])) ||
    (ext === "png" && !starts([137, 80, 78, 71, 13, 10, 26, 10])) ||
    (["jpg", "jpeg"].includes(ext) && !starts([255, 216, 255]))
  )
    throw new AppError(400, "文件内容与扩展名不匹配");
  if (ext === "txt" && bytes.includes(0))
    throw new AppError(400, "TXT 文件不能包含二进制内容");
  return { name, mime, bytes };
}

async function checkTarget(
  db: Executor,
  member: Member,
  companyId: string,
  kind: "material" | "contract",
  projectId: string | null,
  contractId: string | null,
  write = false,
) {
  if (write) requireEditor(member);
  const [company] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(eq(companies.id, companyId));
  if (!company) throw new AppError(404, "客户不存在或无权访问");
  if (kind === "contract") {
    if (!contractId || projectId) throw new AppError(400, "合同附件归属不正确");
    const [contract] = await db
      .select()
      .from(contracts)
      .where(
        and(eq(contracts.id, contractId), eq(contracts.companyId, companyId)),
      )
      .for("share");
    if (!contract) throw new AppError(404, "合同不存在或无权访问");
    if (contract.projectId)
      await projectAccess(db, member, contract.projectId, write);
    else requireAdmin(member);
    return contract.projectId;
  }
  if (contractId) throw new AppError(400, "项目材料不能关联到合同");
  if (projectId) {
    await projectAccess(db, member, projectId, write);
    const [project] = await db
      .select()
      .from(projects)
      .where(
        and(eq(projects.id, projectId), eq(projects.companyId, companyId)),
      );
    if (!project) throw new AppError(404, "项目不存在或无权访问");
  } else requireAdmin(member);
  return projectId;
}

async function boundedForm(req: Request) {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.startsWith("multipart/form-data;"))
    throw new AppError(415, "请使用文件表单上传");
  if (Number(req.headers.get("content-length") || 0) > FILE_LIMIT + 65536)
    throw new AppError(413, "单个文件不能超过 20 MB");
  const reader = req.body?.getReader();
  if (!reader) throw new AppError(400, "缺少上传内容");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > FILE_LIMIT + 65536) {
      await reader.cancel();
      throw new AppError(413, "单个文件不能超过 20 MB");
    }
    chunks.push(value);
  }
  try {
    return await new Response(Buffer.concat(chunks), {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    throw new AppError(400, "无法读取文件，请重新选择");
  }
}

const uploadTarget = z.object({
  companyId: z.uuid(),
  kind: z.enum(["material", "contract"]),
  projectId: z.uuid().nullable(),
  contractId: z.uuid().nullable(),
  key: z.uuid(),
});
export async function uploadFile(
  token: string | undefined,
  req: Request,
  template = false,
) {
  const member = await resolveMember(token);
  if (template) requireAdmin(member);
  else requireEditor(member);
  const form = await boundedForm(req),
    file = form.get("file");
  if (!(file instanceof File)) throw new AppError(400, "请选择文件");
  const d = template
    ? {
        companyId: null,
        projectId: null,
        contractId: null,
        kind: "template" as const,
        key: z.uuid().parse(form.get("key")),
      }
    : uploadTarget.parse({
        companyId: form.get("companyId"),
        kind: form.get("kind"),
        projectId: form.get("projectId") || null,
        contractId: form.get("contractId") || null,
        key: form.get("key"),
      });
  const { name, mime, bytes } = await validateFile(file);
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ ...d, key: undefined, name }))
    .update(bytes)
    .digest("hex");
  const storage = createStorageClient();
  let createdKey: string | undefined;
  try {
    return await authenticated(token, async (db, member) => {
      await db.execute(sql`select pg_advisory_xact_lock(hashtext(${d.key}))`);
      if (d.kind === "template") requireAdmin(member);
      else
        await checkTarget(
          db,
          member,
          d.companyId,
          d.kind,
          d.projectId,
          d.contractId,
          true,
        );
      const [receipt] = template
        ? await db
            .select({
              memberId: templateUploadReceipts.memberId,
              requestHash: templateUploadReceipts.requestHash,
              attachmentId: templateUploadReceipts.templateId,
            })
            .from(templateUploadReceipts)
            .where(eq(templateUploadReceipts.key, d.key))
        : await db
            .select()
            .from(uploadReceipts)
            .where(eq(uploadReceipts.key, d.key));
      if (receipt) {
        if (
          receipt.memberId !== member.id ||
          receipt.requestHash !== requestHash
        )
          throw new AppError(409, "上传标识已用于其他文件，请重新选择文件");
        if (template) {
          const [active] = await db
            .select({ id: templateFiles.id })
            .from(templateFiles)
            .where(
              and(
                eq(templateFiles.id, receipt.attachmentId),
                isNull(templateFiles.retiredAt),
              ),
            );
          if (!active) throw new AppError(409, "此模板已下架，请重新选择文件");
        }
        return { id: receipt.attachmentId, fileName: name };
      }
      const id = randomUUID(),
        objectKey = `private/${id}`;
      createdKey = objectKey;
      await storage.send(
        new PutObjectCommand({
          Bucket: getEnv().S3_BUCKET,
          Key: objectKey,
          Body: bytes,
          ContentType: mime,
        }),
      );
      if (d.kind === "template") {
        await db.insert(templateFiles).values({
          id,
          objectKey,
          fileName: name,
          mimeType: mime,
          size: bytes.length,
          uploadedBy: member.id,
        });
        await db.insert(templateUploadReceipts).values({
          key: d.key,
          memberId: member.id,
          templateId: id,
          requestHash,
        });
      } else {
        await db.insert(attachments).values({
          id,
          companyId: d.companyId,
          projectId: d.projectId,
          contractId: d.contractId,
          kind: d.kind,
          objectKey,
          fileName: name,
          mimeType: mime,
          size: bytes.length,
          uploadedBy: member.id,
        });
        await db.insert(uploadReceipts).values({
          key: d.key,
          memberId: member.id,
          attachmentId: id,
          requestHash,
        });
      }
      await audit(
        db,
        member,
        template
          ? "上传公共模板"
          : d.kind === "contract"
            ? "上传合同附件"
            : "上传项目材料",
        template ? "template" : "attachment",
        id,
        { name },
      );
      return { id, fileName: name };
    });
  } catch (error) {
    if (createdKey)
      await storage
        .send(
          new DeleteObjectCommand({
            Bucket: getEnv().S3_BUCKET,
            Key: createdKey,
          }),
        )
        .catch(() => {});
    throw error;
  } finally {
    storage.destroy();
  }
}

export async function listFiles(
  token: string | undefined,
  companyId: string,
  kind: "material" | "contract",
  contractId: string | null,
) {
  return authenticated(token, async (db, member) => {
    const [company] = await db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.id, companyId));
    if (!company) throw new AppError(404, "客户不存在或无权访问");
    if (member.role !== "admin") {
      const candidates = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.companyId, companyId));
      let allowed = false;
      for (const p of candidates) {
        try {
          await projectAccess(db, member, p.id);
          allowed = true;
          break;
        } catch (e) {
          if (!(e instanceof AppError) || e.status !== 404) throw e;
        }
      }
      if (!allowed) throw new AppError(404, "客户不存在或无权访问");
    }
    if (contractId)
      await checkTarget(db, member, companyId, "contract", null, contractId);
    const files = await db
      .select({ file: attachments, uploaderName: members.name })
      .from(attachments)
      .innerJoin(members, eq(members.id, attachments.uploadedBy))
      .where(
        and(
          eq(attachments.companyId, companyId),
          eq(attachments.kind, kind),
          contractId ? eq(attachments.contractId, contractId) : undefined,
        ),
      )
      .orderBy(desc(attachments.createdAt));
    const visible = [];
    for (const { file, uploaderName } of files) {
      try {
        const pid = await checkTarget(
          db,
          member,
          companyId,
          file.kind,
          file.projectId,
          file.contractId,
        );
        const [p] = pid
          ? await db
              .select({ name: projects.name })
              .from(projects)
              .where(eq(projects.id, pid))
          : [];
        const { objectKey: _private, ...safe } = file;
        void _private;
        visible.push({
          ...safe,
          uploaderName,
          projectName: p?.name || "公司级（仅管理员）",
        });
      } catch (error) {
        if (!(error instanceof AppError) || ![403, 404].includes(error.status))
          throw error;
      }
    }
    return visible;
  });
}

export async function downloadFile(
  token: string | undefined,
  id: string,
  preview = false,
  template = false,
) {
  const storage = createStorageClient();
  try {
    return await authenticated(token, async (db, member) => {
      const [file] = template
        ? await db
            .select()
            .from(templateFiles)
            .where(
              and(eq(templateFiles.id, id), isNull(templateFiles.retiredAt)),
            )
            .for("share")
        : await db.select().from(attachments).where(eq(attachments.id, id));
      if (!file) throw new AppError(404, "文件不存在或无权访问");
      if ("companyId" in file)
        await checkTarget(
          db,
          member,
          file.companyId,
          file.kind,
          file.projectId,
          file.contractId,
        );
      const object = await storage.send(
        new GetObjectCommand({
          Bucket: getEnv().S3_BUCKET,
          Key: file.objectKey,
        }),
      );
      // Bounded to 20 MB; finish reading while the permission transaction is held.
      const bytes = await object.Body?.transformToByteArray();
      if (!bytes) throw new AppError(404, "文件暂时不可用");
      const encoded = encodeURIComponent(file.fileName).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16)}`,
      );
      return new Response(Buffer.from(bytes), {
        headers: {
          "Content-Type": file.mimeType,
          "Content-Disposition": `${preview && ["image/png", "image/jpeg", "application/pdf"].includes(file.mimeType) ? "inline" : "attachment"}; filename="download.${file.fileName.split(".").pop()}"; filename*=UTF-8''${encoded}`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    });
  } finally {
    storage.destroy();
  }
}

export async function updateTemplate(
  token: string | undefined,
  id: string,
  input: unknown,
  retire = false,
) {
  return authenticated(token, async (db, member) => {
    requireAdmin(member);
    const { version } = versionSchema.parse(input);
    const [old] = await db
      .select()
      .from(templateFiles)
      .where(and(eq(templateFiles.id, id), isNull(templateFiles.retiredAt)))
      .for("update");
    if (!old) throw new AppError(404, "模板不存在或已下架");
    if (old.version !== version) throw conflict();
    let name = old.fileName;
    if (!retire) {
      name = validateFileName(
        z.object({ fileName: z.string() }).parse(input).fileName,
      ).name;
      if (
        name.split(".").pop()!.toLowerCase() !==
        old.fileName.split(".").pop()!.toLowerCase()
      )
        throw new AppError(400, "重命名时请保留原文件扩展名");
    }
    await db
      .update(templateFiles)
      .set({
        fileName: name,
        retiredAt: retire ? new Date() : null,
        updatedAt: new Date(),
        version: version + 1,
      })
      .where(eq(templateFiles.id, id));
    await audit(
      db,
      member,
      retire ? "下架公共模板" : "重命名公共模板",
      "template",
      id,
      { before: old.fileName, after: name },
    );
    return { id, version: version + 1 };
  });
}

export async function templateMetadata(token: string | undefined, id: string) {
  return authenticated(token, async (db) => {
    const [file] = await db
      .select({
        id: templateFiles.id,
        fileName: templateFiles.fileName,
        version: templateFiles.version,
      })
      .from(templateFiles)
      .where(and(eq(templateFiles.id, id), isNull(templateFiles.retiredAt)));
    if (!file) throw new AppError(404, "模板不存在或已下架");
    return file;
  });
}

const searchSchema = z.object({
  q: z.string().trim().max(200).default(""),
  kind: z
    .enum(["all", "contract_record", "contract", "material", "template"])
    .default("all"),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
// Apply project scope before matching, counting and paging. Contract attachments
// follow the contract's CURRENT project, including when its association changes.
export async function searchFiles(
  token: string | undefined,
  input: unknown,
): Promise<FileSearchPage> {
  const d = searchSchema.parse(input);
  return authenticated(token, async (db, member) => {
    const visible =
      member.role === "admin"
        ? sql`true`
        : sql`exists (
      select 1 from project_grants g where g.member_id = ${member.id} and g.project_id = p.id
    )`;
    const rows = await db.execute(sql`
      with results as (
        select c.id, 'contract_record'::text as kind, c.name, null::text as "mimeType", null::bigint as size,
          co.id as "companyId", co.name as "companyName", p.id as "projectId", p.name as "projectName",
          c.id as "contractId", c.name as "contractName", null::text as "uploaderName",
          c.created_at as "createdAt", c.updated_at as "updatedAt", null::integer as version
        from contracts c join companies co on co.id = c.company_id
        left join projects p on p.id = c.project_id
        where ${visible}
        union all
        select a.id, a.kind::text, a.file_name, a.mime_type, a.size, co.id, co.name, p.id, p.name,
          c.id, c.name, m.name, a.created_at, a.created_at, null::integer
        from attachments a join companies co on co.id = a.company_id
        join members m on m.id = a.uploaded_by
        left join contracts c on c.id = a.contract_id
        left join projects p on p.id = case when a.kind = 'contract' then c.project_id else a.project_id end
        where ${visible}
        union all
        select t.id, 'template', t.file_name, t.mime_type, t.size, null::uuid, null::text, null::uuid, null::text,
          null::uuid, null::text, m.name, t.created_at, t.updated_at, t.version
        from template_files t join members m on m.id = t.uploaded_by where t.retired_at is null
      ), matched as (
        select * from results where (${d.kind} = 'all' or kind = ${d.kind})
          and (${d.q} = '' or strpos(lower(concat_ws(' ', name, "contractName", "projectName", "companyName")), lower(${d.q})) > 0)
      ), page_rows as (
        select * from matched order by "updatedAt" desc, kind, id limit 25 offset ${(d.page - 1) * 25}
      ) select (select count(*)::integer from matched) as total,
        coalesce((select jsonb_agg(to_jsonb(page_rows) order by "updatedAt" desc, kind, id) from page_rows), '[]'::jsonb) as items
    `);
    const result = rows[0] as unknown as Pick<
      FileSearchPage,
      "items" | "total"
    >;
    return { ...result, page: d.page, pageSize: 25 };
  });
}

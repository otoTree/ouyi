import { cents } from "./money";
import { z } from "zod";
import { contractStates, fees } from "./catalog";
export const idSchema = z.uuid();
const text = (max = 10000) => z.string().trim().max(max);
const day = z
  .union([z.iso.date(), z.literal(""), z.null()])
  .transform((v) => v || null);
export const companySchema = z.object({
  name: text(200).min(1, "请填写公司名称"),
  entityType: z.enum(["company", "team"]),
  track: z.string().min(1).max(100),
  serviceLevel: z.number().int().min(0).max(2147483647),
  industry: text(200).default(""),
  contact: text(100).default(""),
  phone: text(100).default(""),
  focus: text().default(""),
  notes: text().default(""),
  participants: z
    .array(
      z.object({
        name: text(100).min(1),
        memberId: z.uuid().nullable().default(null),
      }),
    )
    .min(1, "至少填写一位参与同事")
    .max(100),
});
export const versionSchema = z.object({ version: z.number().int().positive() });
export const classificationSchema = versionSchema.extend({
  track: companySchema.shape.track,
  serviceLevel: companySchema.shape.serviceLevel,
});
export const projectSchema = z.object({
  companyId: idSchema,
  name: text(200).min(1),
  description: text().optional(),
  policySubcategoryId: z.string().min(1).max(100).nullable().optional(),
  category: z.string().min(1).max(100),
  status: z.string().min(1).max(100),
  ownerMemberId: idSchema.nullable().optional(),
  latestProgress: text().default(""),
  nextAction: text().default(""),
  nextFollowUp: day,
});
const moneyPattern = /^\d{1,14}(\.\d{1,2})?$/;
const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .refine((v) => moneyPattern.test(v), "金额须为非负数，最多两位小数");
export const contractSchema = z
  .object({
    companyId: idSchema,
    projectId: idSchema.nullable(),
    name: text(200).min(1),
    status: z.enum(
      Object.keys(contractStates) as [keyof typeof contractStates],
    ),
    feeType: z.enum(Object.keys(fees) as [keyof typeof fees]),
    amount: money,
    received: money,
    invoiced: money,
    cost: money,
    terms: text(),
    paymentDue: day,
  })
  .refine(
    (v) =>
      !moneyPattern.test(v.amount) ||
      !moneyPattern.test(v.received) ||
      cents(v.received) <= cents(v.amount),
    {
      message: "已收款不能超过合同金额",
      path: ["received"],
    },
  );
export const progressSchema = versionSchema
  .extend({
    status: projectSchema.shape.status.optional(),
    content: text().default(""),
    nextAction: text(),
    nextFollowUp: day,
    recordKind: z.enum(["progress", "contract", "finance"]).default("progress"),
    attachmentIds: z.array(idSchema).max(10).default([]),
    attachmentTarget: z.enum(["project", "contract"]).default("project"),
    contract: z
      .object({
        id: idSchema.optional(),
        version: versionSchema.shape.version.optional(),
        values: contractSchema,
      })
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.recordKind !== "progress" && !v.contract)
      ctx.addIssue({
        code: "custom",
        path: ["contract"],
        message: "请选择或新建财务合同",
      });
    if (v.recordKind === "progress" && v.contract)
      ctx.addIssue({
        code: "custom",
        path: ["contract"],
        message: "请选择合同或财务记录类型",
      });
    if (v.attachmentTarget === "contract" && !v.contract)
      ctx.addIssue({
        code: "custom",
        path: ["attachmentTarget"],
        message: "合同附件需关联财务合同",
      });
    if (new Set(v.attachmentIds).size !== v.attachmentIds.length)
      ctx.addIssue({
        code: "custom",
        path: ["attachmentIds"],
        message: "附件不能重复关联",
      });
  });
export const passwordSchema = z.string().min(12, "密码至少 12 位").max(200);
export const memberSchema = z
  .object({
    name: text(100).min(1),
    email: z
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    role: z.enum(["admin", "editor", "viewer"]),
    projectIds: z.array(idSchema).max(5000),
    password: passwordSchema.optional(),
    status: z.enum(["active", "disabled"]).default("active"),
    emailNotifications: z.boolean().default(false),
    webhookUrl: z.union([z.url(), z.literal("")]).optional(),
  })
  .refine(
    (v) =>
      !v.webhookUrl ||
      /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[\w-]+$/.test(
        v.webhookUrl,
      ),
    {
      message: "请输入企业微信机器人 HTTPS webhook 地址",
      path: ["webhookUrl"],
    },
  );
export const settingsSchema = versionSchema
  .extend({
    enabled: z.boolean(),
    intervalDays: z.number().int().min(1).max(30),
    nextRunAt: z.iso.datetime({ offset: true }),
    emailEnabled: z.boolean(),
    smtpHost: text(253),
    smtpPort: z.number().int().min(1).max(65535),
    smtpSecure: z.boolean(),
    smtpUser: text(200),
    smtpPassword: z.string().max(500).optional(),
    smtpFrom: z.union([z.email(), z.literal("")]),
    webhookEnabled: z.boolean(),
  })
  .refine(
    (v) => !v.emailEnabled || Boolean(v.smtpHost && v.smtpFrom && v.smtpUser),
    "启用邮件前请填写 SMTP 主机、发件邮箱和账号",
  );

export const preferencesSchema = z
  .object({
    version: versionSchema.shape.version,
    emailNotifications: z.boolean(),
    webhookUrl: memberSchema.shape.webhookUrl,
  })
  .refine(
    (v) =>
      !v.webhookUrl ||
      /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[\w-]+$/.test(
        v.webhookUrl,
      ),
    {
      message: "请输入企业微信机器人 HTTPS webhook 地址",
      path: ["webhookUrl"],
    },
  );

export const dictionarySchema = z.object({
  name: text(100).min(1, "请填写名称"),
  description: text(1000).default(""),
  sortOrder: z.number().int().min(0).max(1000000),
  enabled: z.boolean(),
  closed: z.boolean().default(false),
  priority: z.number().int().min(0).max(1000000).default(0),
});

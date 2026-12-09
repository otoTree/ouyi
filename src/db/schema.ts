import { sql } from "drizzle-orm";
import type { ProgressContractChange } from "../features/shared/types";
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  timestamp,
  integer,
  numeric,
  date,
  bigint,
  jsonb,
  primaryKey,
  unique,
  uniqueIndex,
  index,
  check,
  foreignKey,
  boolean,
} from "drizzle-orm/pg-core";

export const memberRole = pgEnum("member_role", ["admin", "editor", "viewer"]);
export const memberStatus = pgEnum("member_status", [
  "invited",
  "active",
  "disabled",
]);
export const contractStatus = pgEnum("contract_status", [
  "draft",
  "negotiating",
  "pending_confirmation",
  "pending_signature",
  "signed",
]);
export const feeType = pgEnum("fee_type", [
  "fixed",
  "installments",
  "success_untriggered",
  "success_triggered",
]);
export const attachmentKind = pgEnum("attachment_kind", [
  "material",
  "contract",
]);

const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const members = pgTable(
  "members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    authSubject: text("auth_subject").unique(),
    passwordHash: text("password_hash"),
    credentialVersion: integer("credential_version").notNull().default(1),
    mustChangePassword: boolean("must_change_password")
      .notNull()
      .default(false),
    version: integer("version").notNull().default(1),
    emailNotifications: boolean("email_notifications").notNull().default(false),
    webhookEncrypted: text("webhook_encrypted"),
    role: memberRole("role").notNull().default("viewer"),
    status: memberStatus("status").notNull().default("invited"),
    ...timestamps(),
  },
  (t) => [
    check("members_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    credentialVersion: integer("credential_version").notNull().default(1),
    rootFingerprint: text("root_fingerprint"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("sessions_member_idx").on(t.memberId),
    index("sessions_expiry_idx").on(t.expiresAt),
  ],
);

// Stable dictionary IDs keep existing records intact when labels change.
const dictionaryFields = () => ({
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  closed: boolean("closed").notNull().default(false),
  priority: integer("priority").notNull().default(0),
  version: integer("version").notNull().default(1),
});
export const trackOptions = pgTable("track_options", {
  id: text("id").primaryKey(),
  ...dictionaryFields(),
});
export const categoryOptions = pgTable("category_options", {
  id: text("id").primaryKey(),
  ...dictionaryFields(),
});
export const policySubcategoryOptions = pgTable("policy_subcategory_options", {
  id: text("id").primaryKey(),
  ...dictionaryFields(),
});
export const statusOptions = pgTable("status_options", {
  id: text("id").primaryKey(),
  ...dictionaryFields(),
});
export const levelOptions = pgTable("level_options", {
  id: integer("id").primaryKey(),
  ...dictionaryFields(),
});

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    entityType: text("entity_type").notNull().default("company"),
    track: text("track")
      .notNull()
      .default("unclassified")
      .references(() => trackOptions.id),
    serviceLevel: integer("service_level")
      .notNull()
      .default(0)
      .references(() => levelOptions.id),
    industry: text("industry").notNull().default(""),
    contact: text("contact").notNull().default(""),
    phone: text("phone").notNull().default(""),
    focus: text("focus").notNull().default(""),
    notes: text("notes").notNull().default(""),
    version: integer("version").notNull().default(1),
    ...timestamps(),
  },
  (t) => [
    check(
      "companies_entity_type_valid",
      sql`${t.entityType} in ('company', 'team')`,
    ),
    index("companies_track_level_idx").on(t.track, t.serviceLevel),
  ],
);

// Business participants do not grant access; only project_grants does.
export const companyParticipants = pgTable(
  "company_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    memberId: uuid("member_id").references(() => members.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("company_participant_member_unique")
      .on(t.companyId, t.memberId)
      .where(sql`${t.memberId} is not null`),
    uniqueIndex("company_participant_name_unique")
      .on(t.companyId, t.name)
      .where(sql`${t.memberId} is null`),
  ],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    policySubcategoryId: text("policy_subcategory_id").references(
      () => policySubcategoryOptions.id,
    ),
    category: text("category")
      .notNull()
      .default("other")
      .references(() => categoryOptions.id),
    status: text("status")
      .notNull()
      .default("not_started")
      .references(() => statusOptions.id),
    ownerMemberId: uuid("owner_member_id").references(() => members.id, {
      onDelete: "restrict",
    }),
    ownerName: text("owner_name").notNull().default(""),
    latestProgress: text("latest_progress").notNull().default(""),
    nextAction: text("next_action").notNull().default(""),
    nextFollowUp: date("next_follow_up"),
    progressUpdatedAt: timestamp("progress_updated_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    ...timestamps(),
  },
  (t) => [
    unique("projects_company_id_unique").on(t.companyId, t.id),
    index("projects_company_idx").on(t.companyId),
    index("projects_owner_idx").on(t.ownerMemberId),
    index("projects_status_followup_idx").on(t.status, t.nextFollowUp),
    index("projects_policy_subcategory_idx").on(t.policySubcategoryId),
    check(
      "projects_description_length",
      sql`char_length(${t.description}) <= 10000`,
    ),
    check(
      "projects_policy_subcategory_valid",
      sql`${t.policySubcategoryId} is null or ${t.category} = 'policy'`,
    ),
  ],
);

export const projectGrants = pgTable(
  "project_grants",
  {
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    grantedBy: uuid("granted_by")
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.memberId, t.projectId] }),
    index("project_grants_project_idx").on(t.projectId),
  ],
);

export const progressLogs = pgTable(
  "progress_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    content: text("content").notNull(),
    statusId: text("status_id").references(() => statusOptions.id, {
      onDelete: "restrict",
    }),
    statusName: text("status_name"),
    recordKind: text("record_kind").notNull().default("progress"),
    contractChange: jsonb("contract_change").$type<ProgressContractChange>(),
    nextAction: text("next_action").notNull().default(""),
    nextFollowUp: date("next_follow_up"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("progress_logs_project_created_idx").on(t.projectId, t.createdAt),
    check(
      "progress_logs_record_kind_valid",
      sql`${t.recordKind} in ('progress', 'contract', 'finance')`,
    ),
  ],
);

export const contracts = pgTable(
  "contracts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    projectId: uuid("project_id"),
    name: text("name").notNull(),
    status: contractStatus("status").notNull().default("draft"),
    feeType: feeType("fee_type").notNull().default("fixed"),
    amount: numeric("amount", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    received: numeric("received", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    invoiced: numeric("invoiced", { precision: 16, scale: 2 })
      .notNull()
      .default("0"),
    cost: numeric("cost", { precision: 16, scale: 2 }).notNull().default("0"),
    terms: text("terms").notNull().default(""),
    paymentDue: date("payment_due"),
    version: integer("version").notNull().default(1),
    ...timestamps(),
  },
  (t) => [
    unique("contracts_company_id_unique").on(t.companyId, t.id),
    foreignKey({
      columns: [t.companyId, t.projectId],
      foreignColumns: [projects.companyId, projects.id],
      name: "contracts_project_same_company_fk",
    }),
    check(
      "contracts_amounts_valid",
      sql`${t.amount} >= 0 and ${t.received} >= 0 and ${t.received} <= ${t.amount} and ${t.invoiced} >= 0 and ${t.cost} >= 0`,
    ),
    index("contracts_company_idx").on(t.companyId),
    index("contracts_project_idx").on(t.projectId),
  ],
);

export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    projectId: uuid("project_id"),
    contractId: uuid("contract_id"),
    progressLogId: uuid("progress_log_id").references(() => progressLogs.id, {
      onDelete: "restrict",
    }),
    kind: attachmentKind("kind").notNull(),
    objectKey: text("object_key").notNull().unique(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.projectId],
      foreignColumns: [projects.companyId, projects.id],
      name: "attachments_project_same_company_fk",
    }),
    foreignKey({
      columns: [t.companyId, t.contractId],
      foreignColumns: [contracts.companyId, contracts.id],
      name: "attachments_contract_same_company_fk",
    }),
    check(
      "attachments_target_valid",
      sql`(${t.kind} = 'contract' and ${t.contractId} is not null and ${t.projectId} is null) or (${t.kind} = 'material' and ${t.contractId} is null)`,
    ),
    check(
      "attachments_size_valid",
      sql`${t.size} > 0 and ${t.size} <= 20971520`,
    ),
    index("attachments_company_kind_idx").on(t.companyId, t.kind),
    index("attachments_contract_idx").on(t.contractId),
    index("attachments_progress_log_idx").on(t.progressLogId),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: uuid("actor_id").references(() => members.id, {
      onDelete: "restrict",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index("audit_logs_created_idx").on(t.createdAt)],
);

export const loginAttempts = pgTable("login_attempts", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  windowStartedAt: timestamp("window_started_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const notificationSettings = pgTable(
  "notification_settings",
  {
    id: integer("id").primaryKey().default(1),
    enabled: boolean("enabled").notNull().default(true),
    intervalDays: integer("interval_days").notNull().default(3),
    nextRunAt: timestamp("next_run_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '3 days'`),
    emailEnabled: boolean("email_enabled").notNull().default(false),
    smtpHost: text("smtp_host").notNull().default(""),
    smtpPort: integer("smtp_port").notNull().default(465),
    smtpSecure: boolean("smtp_secure").notNull().default(true),
    smtpUser: text("smtp_user").notNull().default(""),
    smtpPasswordEncrypted: text("smtp_password_encrypted"),
    smtpFrom: text("smtp_from").notNull().default(""),
    webhookEnabled: boolean("webhook_enabled").notNull().default(false),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "notification_interval_valid",
      sql`${t.intervalDays} between 1 and 30`,
    ),
    check("notification_singleton", sql`${t.id} = 1`),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    projectIds: uuid("project_ids").array().notNull(),
    cycleAt: timestamp("cycle_at", { withTimezone: true }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("notifications_member_cycle_unique").on(t.memberId, t.cycleAt),
    index("notifications_member_created_idx").on(t.memberId, t.createdAt),
  ],
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    channel: text("channel").notNull(),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    error: text("error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    unique("deliveries_notification_channel_unique").on(
      t.notificationId,
      t.channel,
    ),
  ],
);

// A retry key makes uploads idempotent even if the browser loses the response.
export const uploadReceipts = pgTable("upload_receipts", {
  key: uuid("key").primaryKey(),
  memberId: uuid("member_id")
    .notNull()
    .references(() => members.id, { onDelete: "cascade" }),
  attachmentId: uuid("attachment_id")
    .notNull()
    .references(() => attachments.id, { onDelete: "cascade" }),
  requestHash: text("request_hash").notNull(),
});

// Shared templates have no customer/project scope. Retiring preserves receipts
// and audit history while immediately revoking list and download access.
export const templateFiles = pgTable(
  "template_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    objectKey: text("object_key").notNull().unique(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    uploadedBy: uuid("uploaded_by")
      .notNull()
      .references(() => members.id, { onDelete: "restrict" }),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    ...timestamps(),
  },
  (t) => [
    check(
      "template_files_size_valid",
      sql`${t.size} > 0 and ${t.size} <= 20971520`,
    ),
    index("template_files_active_updated_idx").on(t.retiredAt, t.updatedAt),
  ],
);

export const templateUploadReceipts = pgTable("template_upload_receipts", {
  key: uuid("key").primaryKey(),
  memberId: uuid("member_id")
    .notNull()
    .references(() => members.id, { onDelete: "cascade" }),
  templateId: uuid("template_id")
    .notNull()
    .references(() => templateFiles.id, { onDelete: "cascade" }),
  requestHash: text("request_hash").notNull(),
});

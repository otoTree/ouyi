CREATE TABLE "category_options" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "level_options" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "status_options" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "track_options" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
-- Preserve the original IDs, labels and priority semantics on upgrade.
INSERT INTO track_options (id, name, sort_order) VALUES
 ('commercial_space','商业航天',0), ('ai','人工智能',10),
 ('materials_energy','生材能源',20), ('unclassified','待分类',30);
--> statement-breakpoint
INSERT INTO category_options (id, name, sort_order) VALUES
 ('financing','投融资对接',0), ('policy','政策服务',10),
 ('market','市场资源对接',20), ('other','其他咨询',30);
--> statement-breakpoint
INSERT INTO level_options (id, name, sort_order, priority) VALUES
 (0,'未定级',0,0), (1,'一星级（最高）',10,3), (2,'二星级',20,2), (3,'三星级',30,1);
--> statement-breakpoint
INSERT INTO status_options (id, name, sort_order, closed) VALUES
 ('not_started','未开始',0,false), ('in_progress','跟进中',10,false),
 ('awaiting_feedback','等待反馈',20,false), ('paused','暂缓',30,false),
 ('completed','已完成',40,true), ('ended','已结束',50,true);
--> statement-breakpoint
ALTER TABLE "companies" DROP CONSTRAINT "companies_service_level_range";--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "track" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "track" SET DATA TYPE text USING "track"::text;--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "track" SET DEFAULT 'unclassified';--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "category" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "category" SET DATA TYPE text USING "category"::text;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "category" SET DEFAULT 'other';--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "status" SET DATA TYPE text USING "status"::text;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "status" SET DEFAULT 'not_started';--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_track_track_options_id_fk" FOREIGN KEY ("track") REFERENCES "public"."track_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_service_level_level_options_id_fk" FOREIGN KEY ("service_level") REFERENCES "public"."level_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_category_category_options_id_fk" FOREIGN KEY ("category") REFERENCES "public"."category_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_status_status_options_id_fk" FOREIGN KEY ("status") REFERENCES "public"."status_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
DROP TYPE "public"."company_track";--> statement-breakpoint
DROP TYPE "public"."project_category";--> statement-breakpoint
DROP TYPE "public"."project_status";
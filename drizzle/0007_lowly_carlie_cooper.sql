CREATE TABLE "policy_subcategory_options" (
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
CREATE TABLE "template_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"object_key" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" bigint NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"retired_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_files_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "template_files_size_valid" CHECK ("template_files"."size" > 0 and "template_files"."size" <= 20971520)
);
--> statement-breakpoint
CREATE TABLE "template_upload_receipts" (
	"key" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"request_hash" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "policy_subcategory_id" text;--> statement-breakpoint
ALTER TABLE "template_files" ADD CONSTRAINT "template_files_uploaded_by_members_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_upload_receipts" ADD CONSTRAINT "template_upload_receipts_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_upload_receipts" ADD CONSTRAINT "template_upload_receipts_template_id_template_files_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "template_files_active_updated_idx" ON "template_files" USING btree ("retired_at","updated_at");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_policy_subcategory_id_policy_subcategory_options_id_fk" FOREIGN KEY ("policy_subcategory_id") REFERENCES "public"."policy_subcategory_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "projects_policy_subcategory_idx" ON "projects" USING btree ("policy_subcategory_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_description_length" CHECK (char_length("projects"."description") <= 10000);--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_policy_subcategory_valid" CHECK ("projects"."policy_subcategory_id" is null or "projects"."category" = 'policy');
--> statement-breakpoint
INSERT INTO "policy_subcategory_options" ("id", "name", "sort_order") VALUES ('innovation', '创新创业', 0), ('leading_talent', '领军人才', 10);

ALTER TABLE "attachments" ADD COLUMN "progress_log_id" uuid;--> statement-breakpoint
ALTER TABLE "progress_logs" ADD COLUMN "record_kind" text DEFAULT 'progress' NOT NULL;--> statement-breakpoint
ALTER TABLE "progress_logs" ADD COLUMN "contract_change" jsonb;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_progress_log_id_progress_logs_id_fk" FOREIGN KEY ("progress_log_id") REFERENCES "public"."progress_logs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_progress_log_idx" ON "attachments" USING btree ("progress_log_id");--> statement-breakpoint
ALTER TABLE "progress_logs" ADD CONSTRAINT "progress_logs_record_kind_valid" CHECK ("progress_logs"."record_kind" in ('progress', 'contract', 'finance'));
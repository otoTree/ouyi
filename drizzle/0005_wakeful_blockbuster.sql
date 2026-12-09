ALTER TABLE "progress_logs" ADD COLUMN "status_id" text;--> statement-breakpoint
ALTER TABLE "progress_logs" ADD COLUMN "status_name" text;--> statement-breakpoint
ALTER TABLE "progress_logs" ADD CONSTRAINT "progress_logs_status_id_status_options_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."status_options"("id") ON DELETE restrict ON UPDATE no action;
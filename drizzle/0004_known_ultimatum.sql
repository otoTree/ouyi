ALTER TABLE "projects" ADD COLUMN "owner_member_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_member_id_members_id_fk" FOREIGN KEY ("owner_member_id") REFERENCES "public"."members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "projects_owner_idx" ON "projects" USING btree ("owner_member_id");
--> statement-breakpoint
-- Only a unique active account with existing edit access can be matched safely.
-- Duplicate names and unauthorized names remain as legacy text for admin review.
WITH unique_names AS (
  SELECT name FROM members GROUP BY name HAVING count(*) = 1
)
UPDATE projects p SET owner_member_id = m.id
FROM members m JOIN unique_names u ON u.name = m.name
WHERE btrim(p.owner_name) = m.name AND m.status = 'active'
  AND (m.role = 'admin' OR (m.role = 'editor' AND EXISTS (
    SELECT 1 FROM project_grants g WHERE g.member_id = m.id AND g.project_id = p.id
  )));

ALTER TABLE "files" ADD CONSTRAINT "files_team_id_id_key" UNIQUE("team_id","id");--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "cover_file_id" uuid;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "cover_position" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
-- Composite key: a cover can only belong to the same team. Deleting the file only clears the cover, never team_id.
ALTER TABLE "pages" ADD CONSTRAINT "pages_cover_fk" FOREIGN KEY ("team_id","cover_file_id") REFERENCES "public"."files"("team_id","id") ON DELETE SET NULL ("cover_file_id");

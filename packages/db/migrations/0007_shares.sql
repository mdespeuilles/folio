CREATE TABLE "shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"include_children" boolean DEFAULT false NOT NULL,
	"noindex" boolean DEFAULT true NOT NULL,
	"password_hash" text,
	"expires_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "shares_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_page_fk" FOREIGN KEY ("team_id","page_id") REFERENCES "public"."pages"("team_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shares_active_page_key" ON "shares" USING btree ("team_id","page_id") WHERE "shares"."revoked_at" is null;--> statement-breakpoint
ALTER TABLE "shares" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shares" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY shares_scope ON "shares"
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());--> statement-breakpoint
-- A visitor only has a link: they can read (only read) the one share it names. Nothing can be listed.
CREATE FUNCTION app_share_slug() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.share_slug', true), '') $$;--> statement-breakpoint
CREATE POLICY shares_by_slug ON "shares" FOR SELECT
  USING (slug = app_share_slug());

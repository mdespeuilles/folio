CREATE TABLE "database_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"database_id" uuid NOT NULL,
	"position" double precision NOT NULL,
	"values" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "databases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"icon" text DEFAULT 'table' NOT NULL,
	"color" text DEFAULT 'pink' NOT NULL,
	"fields" jsonb NOT NULL,
	"views" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "databases_team_id_id_key" UNIQUE("team_id","id")
);
--> statement-breakpoint
ALTER TABLE "database_rows" ADD CONSTRAINT "database_rows_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "database_rows" ADD CONSTRAINT "database_rows_database_fk" FOREIGN KEY ("team_id","database_id") REFERENCES "public"."databases"("team_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "databases" ADD CONSTRAINT "databases_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "databases" ADD CONSTRAINT "databases_page_fk" FOREIGN KEY ("team_id","page_id") REFERENCES "public"."pages"("team_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "database_rows_team_database_idx" ON "database_rows" USING btree ("team_id","database_id","position");--> statement-breakpoint
CREATE INDEX "databases_team_page_idx" ON "databases" USING btree ("team_id","page_id");--> statement-breakpoint
ALTER TABLE "databases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "databases" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY databases_scope ON "databases"
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());--> statement-breakpoint
ALTER TABLE "database_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "database_rows" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY database_rows_scope ON "database_rows"
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());

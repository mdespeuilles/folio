CREATE TABLE "api_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"hint" text NOT NULL,
	"scopes" text[] NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "database_rows" ADD COLUMN "search_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "database_rows" ADD COLUMN "search" "tsvector" GENERATED ALWAYS AS (to_tsvector('folio_fr'::regconfig, search_text)) STORED;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_member_fk" FOREIGN KEY ("team_id","user_id") REFERENCES "public"."team_members"("team_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_tokens_team_idx" ON "api_tokens" USING btree ("team_id","user_id");--> statement-breakpoint
CREATE INDEX "database_rows_search_idx" ON "database_rows" USING gin ("search");--> statement-breakpoint
ALTER TABLE "api_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "api_tokens" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY api_tokens_scope ON "api_tokens"
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());--> statement-breakpoint
-- A program only has its token: it can read (only read) the one row it names. Nothing can be listed.
CREATE FUNCTION app_token_hash() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.token_hash', true), '') $$;--> statement-breakpoint
CREATE POLICY api_tokens_by_hash ON "api_tokens" FOR SELECT
  USING (token_hash = app_token_hash());--> statement-breakpoint
-- Existing rows become searchable: texts, numbers and dates as they are, options by their name. Pages are searched on their own.
UPDATE "database_rows" r SET "search_text" = left(coalesce((
  SELECT string_agg(CASE WHEN f->>'type' IN ('select', 'multiSelect')
    THEN (SELECT string_agg(o->>'name', ' ') FROM jsonb_array_elements(coalesce(f->'options', '[]'::jsonb)) o WHERE r."values"->(f->>'id') ? (o->>'id'))
    ELSE r."values"->>(f->>'id') END, E'\n' ORDER BY n)
  FROM "databases" d, jsonb_array_elements(d."fields") WITH ORDINALITY AS t(f, n)
  WHERE d."id" = r."database_id" AND d."team_id" = r."team_id" AND f->>'type' NOT IN ('checkbox', 'relation')
), ''), 20000);

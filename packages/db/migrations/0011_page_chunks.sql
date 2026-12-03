-- pgvector ships in the pgvector/pgvector image (docker/compose.yml).
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "page_chunks" (
	"team_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"content" text NOT NULL,
	"source_hash" text NOT NULL,
	"model" text NOT NULL,
	"embedding" vector(384) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_chunks_team_id_page_id_position_pk" PRIMARY KEY("team_id","page_id","position")
);
--> statement-breakpoint
ALTER TABLE "page_chunks" ADD CONSTRAINT "page_chunks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_chunks" ADD CONSTRAINT "page_chunks_page_fk" FOREIGN KEY ("team_id","page_id") REFERENCES "public"."pages"("team_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_chunks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "page_chunks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY page_chunks_scope ON "page_chunks"
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());--> statement-breakpoint
-- What the passages of a page were cut from: when it changes, they are recomputed.
CREATE FUNCTION page_source_hash(title text, content_text text) RETURNS text LANGUAGE sql IMMUTABLE
  AS $$ SELECT md5(title || E'\n' || content_text) $$;--> statement-breakpoint
-- The indexer runs outside any request: this tells it which teams have pages to (re)compute, and nothing else.
-- It then works team by team, under RLS like any request.
CREATE FUNCTION teams_with_stale_chunks(model text) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT DISTINCT p.team_id FROM pages p
    WHERE p.deleted_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM page_chunks c
      WHERE c.team_id = p.team_id AND c.page_id = p.id AND c.position = 0
        AND c.model = teams_with_stale_chunks.model AND c.source_hash = page_source_hash(p.title, p.content_text))
  $$;

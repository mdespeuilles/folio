-- Second isolation barrier. Scope is set per transaction (SET LOCAL app.team_id / app.user_id).
-- Without it, the functions return NULL and no row is visible.
CREATE FUNCTION app_team_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.team_id', true), '')::uuid $$;--> statement-breakpoint
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;--> statement-breakpoint

ALTER TABLE teams ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE teams FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY teams_scope ON teams
  USING (id = app_team_id()) WITH CHECK (id = app_team_id());--> statement-breakpoint
-- A user can read (only read) the teams they belong to.
CREATE POLICY teams_of_user ON teams FOR SELECT
  USING (EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = teams.id AND m.user_id = app_user_id()));--> statement-breakpoint

ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE team_members FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY team_members_scope ON team_members
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());--> statement-breakpoint
CREATE POLICY team_members_of_user ON team_members FOR SELECT
  USING (user_id = app_user_id());--> statement-breakpoint

ALTER TABLE pages ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE pages FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY pages_scope ON pages
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());--> statement-breakpoint

ALTER TABLE files ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE files FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY files_scope ON files
  USING (team_id = app_team_id()) WITH CHECK (team_id = app_team_id());

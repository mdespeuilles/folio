import { sql } from 'drizzle-orm'
import { accounts } from './accounts.ts'
import { createPool, scoped } from './client.ts'
import { databasesRepo } from './repos/databases.ts'
import { favoritesRepo } from './repos/favorites.ts'
import { filesRepo } from './repos/files.ts'
import { membersRepo } from './repos/members.ts'
import { pagesRepo } from './repos/pages.ts'

export { ConflictError, InvalidError, NotFoundError } from './errors.ts'
export type { Membership, Team, User } from './accounts.ts'
export type { DatabaseContent, DatabaseSummary } from './repos/databases.ts'
export type { FileRow } from './repos/files.ts'
export type { MemberSummary } from './repos/members.ts'
export type { NewPage, PageContent, PageSummary, SearchResult } from './repos/pages.ts'
export type { TeamRole } from './schema.ts'

/**
 * The only door to the data. Raw Drizzle access is deliberately not exported:
 * business data is reachable only through `withTeam`, which requires a team id.
 */
export function createDatabase(url: string, options: { max?: number } = {}) {
  const { pool, db } = createPool(url, options.max)
  return {
    accounts: accounts(db),
    withTeam: <T>(teamId: string, fn: (team: TeamScope) => Promise<T>): Promise<T> =>
      scoped(db, { teamId }, tx => fn({ teamId, pages: pagesRepo(tx, teamId), files: filesRepo(tx, teamId), members: membersRepo(tx, teamId), favorites: favoritesRepo(tx, teamId), databases: databasesRepo(tx, teamId) })),
    /** Refuses to run with a role that would silently disable row level security. */
    async assertRestrictedRole() {
      const { rows } = await db.execute<{ unsafe: boolean }>(sql`
        select rolsuper or rolbypassrls or exists (
          select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relowner = r.oid
        ) as unsafe from pg_roles r where rolname = current_user`)
      if (rows[0]?.unsafe !== false) throw new Error('DATABASE_URL must use a role that owns no table and cannot bypass RLS')
    },
    ping: () => db.execute(sql`select 1`),
    close: () => pool.end(),
  }
}

export interface TeamScope {
  teamId: string
  pages: ReturnType<typeof pagesRepo>
  files: ReturnType<typeof filesRepo>
  members: ReturnType<typeof membersRepo>
  favorites: ReturnType<typeof favoritesRepo>
  databases: ReturnType<typeof databasesRepo>
}
export type Database = ReturnType<typeof createDatabase>

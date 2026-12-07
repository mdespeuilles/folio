import { and, eq, gt, isNull, or, sql } from 'drizzle-orm'
import { accounts } from './accounts.ts'
import { createPool, scoped } from './client.ts'
import { chunksRepo } from './repos/chunks.ts'
import { connectionsRepo, isOauthToken, type IssuedTokens } from './repos/connections.ts'
import { databasesRepo } from './repos/databases.ts'
import { favoritesRepo } from './repos/favorites.ts'
import { filesRepo } from './repos/files.ts'
import { membersRepo } from './repos/members.ts'
import { pagesRepo } from './repos/pages.ts'
import { isShareSlug, sharesRepo } from './repos/shares.ts'
import { hashToken, isTokenLike, type TokenScope, tokensRepo } from './repos/tokens.ts'
import { versionsRepo } from './repos/versions.ts'
import { apiTokens, oauthTokens, shares, users } from './schema.ts'

export { ConflictError, InvalidError, NotFoundError } from './errors.ts'
export type { Membership, Team, User } from './accounts.ts'
export { pkceChallenge, type ConnectionSummary, type IssuedTokens } from './repos/connections.ts'
export type { Chunk, Passage, SimilarPage, StalePage } from './repos/chunks.ts'
export type { DatabaseContent, DatabaseSummary, FileInfo, RowResult } from './repos/databases.ts'
export type { FileRow } from './repos/files.ts'
export type { MemberSummary } from './repos/members.ts'
export type { NewPage, PageContent, PageSummary, SearchResult } from './repos/pages.ts'
export { hashPassword, verifyPasswordHash } from './password.ts'
export type { ShareSettings, ShareState } from './repos/shares.ts'
export { contentHash, type Version, type VersionAuthor, type VersionKind, type VersionSummary } from './repos/versions.ts'
export { TOKEN_SCOPES, type TokenScope, type TokenSummary } from './repos/tokens.ts'
export type { TeamRole } from './schema.ts'

/**
 * The only door to the data. Raw Drizzle access is deliberately not exported:
 * business data is reachable only through `withTeam`, which requires a team id.
 */
export function createDatabase(url: string, options: { max?: number } = {}) {
  const { pool, db } = createPool(url, options.max)
  /** The team and the connection of an OAuth token. RLS limits this read to the token presented. */
  async function oauthToken(kind: 'code' | 'access' | 'refresh', token: string) {
    if (!isOauthToken(kind, token)) return null
    const tokenHash = hashToken(token)
    return scoped(db, { tokenHash }, async (tx) => {
      const [row] = await tx.select({ teamId: oauthTokens.teamId, grantId: oauthTokens.grantId, expiresAt: oauthTokens.expiresAt }).from(oauthTokens).where(and(eq(oauthTokens.tokenHash, tokenHash), eq(oauthTokens.kind, kind)))
      return row ?? null
    })
  }
  return {
    accounts: accounts(db),
    withTeam: <T>(teamId: string, fn: (team: TeamScope) => Promise<T>): Promise<T> =>
      scoped(db, { teamId }, tx => fn({ teamId, pages: pagesRepo(tx, teamId), files: filesRepo(tx, teamId), members: membersRepo(tx, teamId), favorites: favoritesRepo(tx, teamId), databases: databasesRepo(tx, teamId), shares: sharesRepo(tx, teamId), tokens: tokensRepo(tx, teamId), connections: connectionsRepo(tx, teamId), versions: versionsRepo(tx, teamId), chunks: chunksRepo(tx, teamId) })),
    /**
     * The share behind a public link: the only read without a team, limited by RLS to the link presented.
     * Null when unknown, disabled, revoked or expired: callers answer 404 to all four.
     */
    async publicShare(slug: string): Promise<PublicShare | null> {
      if (!isShareSlug(slug)) return null
      return scoped(db, { shareSlug: slug }, async (tx) => {
        const [row] = await tx.select({
          id: shares.id, teamId: shares.teamId, pageId: shares.pageId, includeChildren: shares.includeChildren, noindex: shares.noindex, passwordHash: shares.passwordHash, author: users.name,
        }).from(shares).leftJoin(users, eq(users.id, shares.createdBy))
          .where(and(eq(shares.slug, slug), shares.enabled, isNull(shares.revokedAt), or(isNull(shares.expiresAt), gt(shares.expiresAt, sql`now()`))))
        return row ?? null
      })
    },
    /** Who a token speaks for. RLS limits this read to the token presented; null when it is unknown or revoked. */
    async apiToken(token: string): Promise<ApiToken | null> {
      if (!isTokenLike(token)) return null
      const tokenHash = hashToken(token)
      return scoped(db, { tokenHash }, async (tx) => {
        const [row] = await tx.select({ id: apiTokens.id, teamId: apiTokens.teamId, userId: apiTokens.userId, scopes: apiTokens.scopes }).from(apiTokens).where(eq(apiTokens.tokenHash, tokenHash))
        return row ? { ...row, scopes: row.scopes as TokenScope[] } : null
      })
    },
    /** Who an OAuth access token speaks for; null when it is unknown, expired or revoked. */
    async oauthAccess(token: string): Promise<ApiToken | null> {
      const row = await oauthToken('access', token)
      if (!row || row.expiresAt.getTime() <= Date.now()) return null
      return scoped(db, { teamId: row.teamId }, tx => connectionsRepo(tx, row.teamId).grantOf(row.grantId))
    },
    async oauthExchange(kind: 'code' | 'refresh', token: string, proof: { clientId: string, redirectUri?: string, codeVerifier?: string }): Promise<IssuedTokens | null> {
      const row = await oauthToken(kind, token)
      return row && scoped(db, { teamId: row.teamId }, tx => connectionsRepo(tx, row.teamId).exchange(kind, token, row.grantId, proof))
    },
    /** Unknown tokens are not an error (RFC 7009). */
    async oauthDisconnect(token: string, clientId: string): Promise<void> {
      const row = await oauthToken('refresh', token) ?? await oauthToken('access', token)
      if (row) await scoped(db, { teamId: row.teamId }, tx => connectionsRepo(tx, row.teamId).disconnect(row.grantId, clientId))
    },
    /** Teams with pages whose passages are to (re)compute: the indexer then works in each team under RLS. */
    async teamsWithStaleChunks(model: string): Promise<string[]> {
      const { rows } = await db.execute<{ team_id: string }>(sql`select teams_with_stale_chunks as team_id from teams_with_stale_chunks(${model})`)
      return rows.map(row => row.team_id)
    },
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

export interface ApiToken { id: string, teamId: string, userId: string, scopes: TokenScope[] }
export interface PublicShare { id: string, teamId: string, pageId: string, includeChildren: boolean, noindex: boolean, passwordHash: string | null, author: string | null }

export interface TeamScope {
  teamId: string
  pages: ReturnType<typeof pagesRepo>
  files: ReturnType<typeof filesRepo>
  members: ReturnType<typeof membersRepo>
  favorites: ReturnType<typeof favoritesRepo>
  databases: ReturnType<typeof databasesRepo>
  shares: ReturnType<typeof sharesRepo>
  tokens: ReturnType<typeof tokensRepo>
  connections: ReturnType<typeof connectionsRepo>
  versions: ReturnType<typeof versionsRepo>
  chunks: ReturnType<typeof chunksRepo>
}
export type Database = ReturnType<typeof createDatabase>

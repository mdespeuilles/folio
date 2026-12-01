import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, isNotNull, lt, ne, or, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { ConflictError, NotFoundError } from '../errors.ts'
import { oauthGrants, oauthTokens, teamMembers, users } from '../schema.ts'
import { hashToken, type TokenScope } from './tokens.ts'

export interface ConnectionSummary { id: string, name: string, host: string, scopes: string[], owner: string, mine: boolean, lastUsedAt: Date | null, createdAt: Date }
export interface NewConnection { clientId: string, clientName: string, redirectUri: string, codeChallenge: string, scopes: TokenScope[] }
export interface IssuedTokens { accessToken: string, refreshToken: string, expiresIn: number, scopes: TokenScope[] }
type Kind = 'code' | 'access' | 'refresh'

const MAX_PER_USER = 20
const LIFETIME_S: Record<Kind, number> = { code: 5 * 60, access: 3600, refresh: 60 * 86_400 }
/** A program that lost the answer, or asked twice at once, may present its refresh token again for a moment. */
const REUSE_GRACE_MS = 30_000
const prefix: Record<Kind, string> = { code: 'foc_', access: 'foa_', refresh: 'for_' }

export const isOauthToken = (kind: Kind, token: string) => token.startsWith(prefix[kind]) && /^[\w-]{43}$/.test(token.slice(4))
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

export function connectionsRepo(tx: Tx, teamId: string) {
  const ofGrant = (id: string) => and(eq(oauthTokens.teamId, teamId), eq(oauthTokens.grantId, id))
  const alive = sql`exists (select 1 from ${oauthTokens} t where t.team_id = ${oauthGrants.teamId} and t.grant_id = ${oauthGrants.id} and t.used_at is null and t.expires_at > now())`

  async function issue(kind: Kind, grantId: string, extra: { codeChallenge?: string, redirectUri?: string } = {}): Promise<string> {
    const token = prefix[kind] + randomBytes(32).toString('base64url')
    await tx.insert(oauthTokens).values({ tokenHash: hashToken(token), teamId, grantId, kind, expiresAt: new Date(Date.now() + LIFETIME_S[kind] * 1000), ...extra })
    return token
  }

  return {
    /** Everyone's for those who manage the team, otherwise one's own. */
    list: (userId: string, everyone: boolean): Promise<ConnectionSummary[]> =>
      tx.select({
        id: oauthGrants.id, name: oauthGrants.clientName, host: oauthGrants.redirectHost, scopes: oauthGrants.scopes, owner: users.name,
        mine: sql<boolean>`${oauthGrants.userId} = ${userId}`, lastUsedAt: oauthGrants.lastUsedAt, createdAt: oauthGrants.createdAt,
      }).from(oauthGrants).innerJoin(users, eq(users.id, oauthGrants.userId))
        .where(and(eq(oauthGrants.teamId, teamId), isNotNull(oauthGrants.connectedAt), alive, everyone ? undefined : eq(oauthGrants.userId, userId)))
        .orderBy(desc(oauthGrants.createdAt)),

    /** The person agreed: the code goes back to the program, which exchanges it. */
    async authorize(userId: string, input: NewConnection): Promise<string> {
      await tx.delete(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), sql`not ${alive}`))
      const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.userId, userId)))
      if ((count?.total ?? 0) >= MAX_PER_USER) throw new ConflictError('too_many_connections')
      const [grant] = await tx.insert(oauthGrants).values({
        teamId, userId, clientHash: hashToken(input.clientId), clientName: input.clientName, redirectHost: new URL(input.redirectUri).hostname, scopes: input.scopes,
      }).returning({ id: oauthGrants.id })
      return issue('code', grant!.id, { codeChallenge: input.codeChallenge, redirectUri: input.redirectUri })
    },

    /**
     * A code or a refresh token, against new tokens. Null is a refusal, whatever the reason.
     * Presented a second time, it may have been stolen: the connection ends, for the thief and for the program.
     */
    async exchange(kind: 'code' | 'refresh', token: string, grantId: string, proof: { clientId: string, redirectUri?: string, codeVerifier?: string }): Promise<IssuedTokens | null> {
      // Locked first: two exchanges of the same token are seen one after the other.
      const [grant] = await tx.select().from(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, grantId))).for('update')
      const [row] = await tx.select().from(oauthTokens).where(and(ofGrant(grantId), eq(oauthTokens.tokenHash, hashToken(token)), eq(oauthTokens.kind, kind)))
      if (!grant || !row || grant.clientHash !== hashToken(proof.clientId) || row.expiresAt.getTime() <= Date.now()) return null
      if (kind === 'code' && (row.redirectUri !== proof.redirectUri || !proof.codeVerifier || row.codeChallenge !== pkceChallenge(proof.codeVerifier))) return null
      if (row.usedAt && (kind === 'code' || Date.now() - row.usedAt.getTime() > REUSE_GRACE_MS)) {
        await tx.delete(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, grantId)))
        return null
      }
      const [member] = await tx.select({ role: teamMembers.role }).from(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, grant.userId), ne(teamMembers.role, 'guest')))
      if (!member) return null
      if (!row.usedAt) await tx.update(oauthTokens).set({ usedAt: new Date() }).where(and(ofGrant(grantId), eq(oauthTokens.tokenHash, row.tokenHash)))
      await tx.delete(oauthTokens).where(and(ofGrant(grantId), or(lt(oauthTokens.expiresAt, sql`now()`), lt(oauthTokens.usedAt, sql`now() - interval '7 days'`))))
      if (!grant.connectedAt) await tx.update(oauthGrants).set({ connectedAt: new Date() }).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, grantId)))
      return { accessToken: await issue('access', grantId), refreshToken: await issue('refresh', grantId), expiresIn: LIFETIME_S.access, scopes: grant.scopes as TokenScope[] }
    },

    /** Who an access token speaks for. */
    async grantOf(grantId: string): Promise<{ id: string, teamId: string, userId: string, scopes: TokenScope[] } | null> {
      const [row] = await tx.select({ id: oauthGrants.id, teamId: oauthGrants.teamId, userId: oauthGrants.userId, scopes: oauthGrants.scopes }).from(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, grantId)))
      return row ? { ...row, scopes: row.scopes as TokenScope[] } : null
    },

    /** By a person: one's own, or anyone's for those who manage the team. */
    async revoke(id: string, userId: string, everyone: boolean): Promise<void> {
      const rows = await tx.delete(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, id), everyone ? undefined : eq(oauthGrants.userId, userId))).returning({ id: oauthGrants.id })
      if (!rows.length) throw new NotFoundError()
    },

    /** By the program itself. */
    async disconnect(grantId: string, clientId: string): Promise<void> {
      await tx.delete(oauthGrants).where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, grantId), eq(oauthGrants.clientHash, hashToken(clientId))))
    },

    /** At most once a minute. */
    async touch(id: string): Promise<void> {
      await tx.update(oauthGrants).set({ lastUsedAt: new Date() })
        .where(and(eq(oauthGrants.teamId, teamId), eq(oauthGrants.id, id), sql`(${oauthGrants.lastUsedAt} is null or ${oauthGrants.lastUsedAt} < now() - interval '1 minute')`))
    },
  }
}

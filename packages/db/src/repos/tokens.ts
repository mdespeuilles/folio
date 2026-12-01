import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { ConflictError, NotFoundError } from '../errors.ts'
import { apiTokens, users } from '../schema.ts'

export const TOKEN_SCOPES = ['read', 'write'] as const
export type TokenScope = (typeof TOKEN_SCOPES)[number]
export interface TokenSummary { id: string, name: string, hint: string, scopes: string[], owner: string, lastUsedAt: Date | null, createdAt: Date }

const MAX_TOKENS = 50
/** 256 random bits: a plain hash is enough, there is nothing to guess. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const isTokenLike = (token: string) => /^folio_[\w-]{43}$/.test(token)

export function tokensRepo(tx: Tx, teamId: string) {
  return {
    list: (): Promise<TokenSummary[]> =>
      tx.select({ id: apiTokens.id, name: apiTokens.name, hint: apiTokens.hint, scopes: apiTokens.scopes, owner: users.name, lastUsedAt: apiTokens.lastUsedAt, createdAt: apiTokens.createdAt })
        .from(apiTokens).innerJoin(users, eq(users.id, apiTokens.userId))
        .where(eq(apiTokens.teamId, teamId)).orderBy(desc(apiTokens.createdAt)),

    /** The token itself is returned once, and never stored. */
    async create(userId: string, name: string, scopes: TokenScope[]): Promise<string> {
      const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(apiTokens).where(eq(apiTokens.teamId, teamId))
      if ((count?.total ?? 0) >= MAX_TOKENS) throw new ConflictError('too_many_tokens')
      const token = `folio_${randomBytes(32).toString('base64url')}`
      await tx.insert(apiTokens).values({ teamId, userId, name, tokenHash: hashToken(token), hint: token.slice(0, 10), scopes })
      return token
    },

    async revoke(id: string): Promise<void> {
      const rows = await tx.delete(apiTokens).where(and(eq(apiTokens.teamId, teamId), eq(apiTokens.id, id))).returning({ id: apiTokens.id })
      if (!rows.length) throw new NotFoundError()
    },

    /** At most once a minute. */
    async touch(id: string): Promise<void> {
      await tx.update(apiTokens).set({ lastUsedAt: new Date() })
        .where(and(eq(apiTokens.teamId, teamId), eq(apiTokens.id, id), sql`(${apiTokens.lastUsedAt} is null or ${apiTokens.lastUsedAt} < now() - interval '1 minute')`))
    },
  }
}

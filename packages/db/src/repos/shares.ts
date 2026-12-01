import { randomBytes } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { NotFoundError } from '../errors.ts'
import { pages, shares } from '../schema.ts'

export interface ShareSettings { enabled?: boolean, includeChildren?: boolean, noindex?: boolean, expiresAt?: Date | null, passwordHash?: string | null }
export interface ShareState { slug: string, enabled: boolean, includeChildren: boolean, noindex: boolean, hasPassword: boolean, expiresAt: Date | null, createdAt: Date }

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'
/** 130 random bits: cannot be guessed, and says nothing about the page. */
export const shareSlug = () => [...randomBytes(26)].map(byte => ALPHABET[byte % 32]).join('')
export const isShareSlug = (value: string) => /^[a-z2-7]{26}$/.test(value)

export function sharesRepo(tx: Tx, teamId: string) {
  const active = (pageId: string) => and(eq(shares.teamId, teamId), eq(shares.pageId, pageId), isNull(shares.revokedAt))
  const livePage = async (pageId: string) => {
    const [page] = await tx.select({ id: pages.id, parentId: pages.parentId }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, pageId), isNull(pages.deletedAt)))
    if (!page) throw new NotFoundError()
    return page
  }
  const get = async (pageId: string): Promise<ShareState | null> => {
    const [row] = await tx.select().from(shares).where(active(pageId))
    return row
      ? { slug: row.slug, enabled: row.enabled, includeChildren: row.includeChildren, noindex: row.noindex, hasPassword: row.passwordHash !== null, expiresAt: row.expiresAt, createdAt: row.createdAt }
      : null
  }

  return {
    async get(pageId: string): Promise<ShareState | null> {
      await livePage(pageId)
      return get(pageId)
    },

    /** Titles of the pages above whose public link also shows this one. */
    async inheritedFrom(pageId: string): Promise<{ id: string, title: string }[]> {
      const result = await tx.execute<{ id: string, title: string }>(sql`
        with recursive up as (
          select id, parent_id, title, 0 as depth from pages where team_id = ${teamId} and id = ${pageId}
          union
          select p.id, p.parent_id, p.title, up.depth + 1 from pages p join up on p.id = up.parent_id where p.team_id = ${teamId} and p.deleted_at is null
        )
        select up.id, up.title from up join shares s on s.page_id = up.id and s.team_id = ${teamId}
        where up.depth > 0 and s.revoked_at is null and s.enabled and s.include_children and (s.expires_at is null or s.expires_at > now())
        order by up.depth`)
      return result.rows
    },

    /** Publishes the page, or changes its link. */
    async save(pageId: string, userId: string, settings: ShareSettings): Promise<ShareState> {
      await livePage(pageId)
      await tx.insert(shares).values({ teamId, pageId, slug: shareSlug(), createdBy: userId }).onConflictDoNothing()
      if (Object.values(settings).some(value => value !== undefined)) await tx.update(shares).set(settings).where(active(pageId))
      return (await get(pageId))!
    },

    /** For good: the next link will be another one. */
    async revoke(pageId: string): Promise<void> {
      await livePage(pageId)
      await tx.update(shares).set({ revokedAt: new Date(), enabled: false, passwordHash: null }).where(active(pageId))
    },
  }
}

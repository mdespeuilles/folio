import { and, asc, eq, isNull } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { NotFoundError } from '../errors.ts'
import { favorites, pages } from '../schema.ts'

/** Favorites are personal: every query also carries the user. */
export function favoritesRepo(tx: Tx, teamId: string) {
  const own = (userId: string, pageId: string) => and(eq(favorites.teamId, teamId), eq(favorites.userId, userId), eq(favorites.pageId, pageId))
  return {
    /** Oldest first. A trashed page keeps its star but is not listed. */
    async list(userId: string): Promise<string[]> {
      const rows = await tx.select({ id: favorites.pageId }).from(favorites)
        .innerJoin(pages, and(eq(pages.teamId, favorites.teamId), eq(pages.id, favorites.pageId)))
        .where(and(eq(favorites.teamId, teamId), eq(favorites.userId, userId), isNull(pages.deletedAt)))
        .orderBy(asc(favorites.createdAt))
      return rows.map(row => row.id)
    },
    async add(userId: string, pageId: string): Promise<void> {
      const [page] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, pageId), isNull(pages.deletedAt)))
      if (!page) throw new NotFoundError()
      await tx.insert(favorites).values({ teamId, userId, pageId }).onConflictDoNothing()
    },
    async remove(userId: string, pageId: string): Promise<void> {
      const [page] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, pageId)))
      if (!page) throw new NotFoundError()
      await tx.delete(favorites).where(own(userId, pageId))
    },
  }
}

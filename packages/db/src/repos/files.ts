import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { NotFoundError } from '../errors.ts'
import { files, pages } from '../schema.ts'

export type FileRow = typeof files.$inferSelect

export function filesRepo(tx: Tx, teamId: string) {
  const own = (id: string) => and(eq(files.teamId, teamId), eq(files.id, id))
  return {
    async create(input: Pick<FileRow, 'id' | 'pageId' | 's3Key' | 'filename' | 'mime' | 'size'>): Promise<FileRow> {
      const [row] = await tx.insert(files).values({ ...input, teamId }).returning()
      return row!
    },
    async get(id: string): Promise<FileRow> {
      const [row] = await tx.select().from(files).where(own(id))
      if (!row) throw new NotFoundError()
      return row
    },
    async getUploaded(id: string): Promise<FileRow> {
      const [row] = await tx.select().from(files).where(and(own(id), isNotNull(files.uploadedAt)))
      if (!row) throw new NotFoundError()
      return row
    },
    /** Uploaded or not. A file only trashed pages show looks like an unknown one. */
    async getVisible(id: string): Promise<FileRow> {
      const [row] = await tx.select().from(files).where(own(id))
      if (!row) throw new NotFoundError()
      const [page] = await tx.select({ id: pages.id }).from(pages).where(and(
        eq(pages.teamId, teamId), isNull(pages.deletedAt),
        sql`(${pages.id} = ${row.pageId} or ${pages.contentJson}::text like ${`%${id}%`})`,
      )).limit(1)
      if (!page) throw new NotFoundError()
      return row
    },
    listUploaded: async (ids: string[]): Promise<FileRow[]> =>
      (ids.length ? tx.select().from(files).where(and(eq(files.teamId, teamId), inArray(files.id, ids), isNotNull(files.uploadedAt))) : []),
    async confirm(id: string): Promise<void> {
      await tx.update(files).set({ uploadedAt: new Date() }).where(own(id))
    },
    async remove(id: string): Promise<void> {
      await tx.delete(files).where(own(id))
    },
  }
}

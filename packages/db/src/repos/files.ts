import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { NotFoundError } from '../errors.ts'
import { databaseRows, databases, files, pages } from '../schema.ts'

export type FileRow = typeof files.$inferSelect

export function filesRepo(tx: Tx, teamId: string) {
  const own = (id: string) => and(eq(files.teamId, teamId), eq(files.id, id))
  const get = async (id: string): Promise<FileRow> => {
    const [row] = await tx.select().from(files).where(own(id))
    if (!row) throw new NotFoundError()
    return row
  }
  /** A row of a database whose page is live shows it. */
  const shownByLiveDatabase = async (id: string) => {
    const [found] = await tx.select({ id: databaseRows.id }).from(databaseRows)
      .innerJoin(databases, and(eq(databases.teamId, databaseRows.teamId), eq(databases.id, databaseRows.databaseId)))
      .innerJoin(pages, and(eq(pages.teamId, databases.teamId), eq(pages.id, databases.pageId)))
      .where(and(eq(databaseRows.teamId, teamId), isNull(pages.deletedAt), sql`${databaseRows.values}::text like ${`%${id}%`}`)).limit(1)
    return !!found
  }
  return {
    async create(input: Pick<FileRow, 'id' | 'pageId' | 's3Key' | 'filename' | 'mime' | 'size'>, resume = false): Promise<FileRow> {
      const insert = tx.insert(files).values({ ...input, teamId })
      const [row] = await (resume ? insert.onConflictDoNothing({ target: files.id }) : insert).returning()
      return row ?? get(input.id)
    },
    get,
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
      if (!page && !await shownByLiveDatabase(id)) throw new NotFoundError()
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

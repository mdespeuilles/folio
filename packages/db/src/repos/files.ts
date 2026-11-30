import { and, eq, isNotNull } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { NotFoundError } from '../errors.ts'
import { files } from '../schema.ts'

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
    async confirm(id: string): Promise<void> {
      await tx.update(files).set({ uploadedAt: new Date() }).where(own(id))
    },
    async remove(id: string): Promise<void> {
      await tx.delete(files).where(own(id))
    },
  }
}

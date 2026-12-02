import { createHash } from 'node:crypto'
import { and, desc, eq, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { NotFoundError } from '../errors.ts'
import { pages, pageVersions } from '../schema.ts'

export type VersionKind = 'auto' | 'before' | 'restored'
export interface VersionAuthor { id: string, name: string, agent?: string }
export interface VersionSummary { id: string, title: string, kind: VersionKind, authors: VersionAuthor[], createdAt: Date }
export interface Version extends VersionSummary { contentJson: Record<string, unknown> }
export interface NewVersion { contentJson: Record<string, unknown>, kind: VersionKind, authors: VersionAuthor[], createdAt?: Date }

const MAX_LISTED = 500
export const contentHash = (json: Record<string, unknown>) => createHash('sha256').update(JSON.stringify(json)).digest('hex')

export function versionsRepo(tx: Tx, teamId: string) {
  const ofPage = (pageId: string) => and(eq(pageVersions.teamId, teamId), eq(pageVersions.pageId, pageId))
  const summary = { id: pageVersions.id, title: pageVersions.title, kind: pageVersions.kind, authors: pageVersions.authors, createdAt: pageVersions.createdAt }

  return {
    async latest(pageId: string): Promise<{ hash: string, createdAt: Date } | null> {
      const [row] = await tx.select({ hash: pageVersions.contentHash, createdAt: pageVersions.createdAt }).from(pageVersions).where(ofPage(pageId)).orderBy(desc(pageVersions.createdAt)).limit(1)
      return row ?? null
    },

    /** Null when the page already says that, in its last version. Older versions are thinned out at the same time. */
    async add(pageId: string, input: NewVersion): Promise<string | null> {
      const [page] = await tx.select({ title: pages.title }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, pageId))).for('update')
      if (!page) throw new NotFoundError()
      const hash = contentHash(input.contentJson)
      const [last] = await tx.select({ hash: pageVersions.contentHash }).from(pageVersions).where(ofPage(pageId)).orderBy(desc(pageVersions.createdAt)).limit(1)
      if (last?.hash === hash) return null
      const [row] = await tx.insert(pageVersions).values({
        teamId, pageId, title: page.title, contentJson: input.contentJson, contentHash: hash, kind: input.kind, authors: input.authors, ...(input.createdAt && { createdAt: input.createdAt }),
      }).returning({ id: pageVersions.id })
      // All of the last 7 days, then the last of each day for 3 months, then the last of each month.
      const bucket = (alias: string) => sql.raw(`case when ${alias}.created_at > now() - interval '90 days' then date_trunc('day', ${alias}.created_at) else date_trunc('month', ${alias}.created_at) end`)
      await tx.execute(sql`delete from page_versions v where v.team_id = ${teamId} and v.page_id = ${pageId} and v.created_at < now() - interval '7 days'
        and exists (select 1 from page_versions w where w.team_id = v.team_id and w.page_id = v.page_id and w.created_at > v.created_at and ${bucket('w')} = ${bucket('v')})`)
      return row!.id
    },

    async list(pageId: string): Promise<VersionSummary[]> {
      return tx.select(summary).from(pageVersions).where(ofPage(pageId)).orderBy(desc(pageVersions.createdAt)).limit(MAX_LISTED)
    },

    async get(pageId: string, id: string): Promise<Version> {
      const [row] = await tx.select({ ...summary, contentJson: pageVersions.contentJson }).from(pageVersions).where(and(ofPage(pageId), eq(pageVersions.id, id)))
      if (!row) throw new NotFoundError()
      return row
    },
  }
}

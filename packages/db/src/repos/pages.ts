import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { ConflictError, NotFoundError } from '../errors.ts'
import { files, pages, pageVersions } from '../schema.ts'
import { databaseShowingFile, handOverDatabases } from './databases.ts'
import { toPrefixQuery } from './search.ts'

const summary = {
  id: pages.id,
  parentId: pages.parentId,
  position: pages.position,
  title: pages.title,
  icon: pages.icon,
  color: pages.color,
  fullWidth: pages.fullWidth,
  coverFileId: pages.coverFileId,
  coverPosition: pages.coverPosition,
  updatedAt: pages.updatedAt,
  deletedAt: pages.deletedAt,
}
export type PageSummary = Pick<typeof pages.$inferSelect, keyof typeof summary>

export interface PageContent { ydoc: Uint8Array, contentJson: Record<string, unknown>, contentText: string }
export interface NewPage extends PageContent { id?: string, parentId?: string | null, title?: string, icon?: string, color?: string, createdBy: string }

/** `snippet` marks the matches between U+0001 and U+0002, so that the client never has to trust HTML. */
export interface SearchResult { id: string, snippet: string }

/** Every query carries the team filter explicitly; RLS is only the second barrier. */
export function pagesRepo(tx: Tx, teamId: string) {
  const own = (id: string) => and(eq(pages.teamId, teamId), eq(pages.id, id))
  const siblings = (parentId: string | null) => and(
    eq(pages.teamId, teamId),
    parentId ? eq(pages.parentId, parentId) : isNull(pages.parentId),
    isNull(pages.deletedAt),
  )
  /** Serializes tree changes inside a team, so concurrent moves cannot build a cycle. */
  const lockTree = () => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${teamId}, 0))`)

  const get = async (id: string): Promise<PageSummary> => {
    const [row] = await tx.select(summary).from(pages).where(own(id))
    if (!row) throw new NotFoundError()
    return row
  }
  const getLive = async (id: string) => {
    const row = await get(id)
    if (row.deletedAt) throw new NotFoundError()
    return row
  }
  const descendants = async (id: string): Promise<string[]> => {
    const result = await tx.execute<{ id: string }>(sql`
      with recursive tree as (
        select id from pages where team_id = ${teamId} and id = ${id}
        union
        select p.id from pages p join tree t on p.parent_id = t.id where p.team_id = ${teamId}
      ) select id from tree`)
    return result.rows.map(r => r.id)
  }
  const nextPosition = async (parentId: string | null) => {
    const [row] = await tx.select({ next: sql<number>`coalesce(max(${pages.position}) + 1, 0)::int` }).from(pages).where(siblings(parentId))
    return row?.next ?? 0
  }

  return {
    get,
    getLive,
    list: (): Promise<PageSummary[]> =>
      tx.select(summary).from(pages)
        .where(and(eq(pages.teamId, teamId), isNull(pages.deletedAt)))
        .orderBy(asc(pages.position), asc(pages.createdAt)),

    /** Best matches first: exact words in titles, then in contents. Trashed pages are left out. */
    async search(query: string): Promise<SearchResult[]> {
      const prefix = toPrefixQuery(query)
      if (!prefix) return []
      const like = `%${query.trim().replace(/[\\%_]/g, '\\$&')}%`
      const result = await tx.execute<{ id: string, snippet: string }>(sql`
        with q as (select to_tsquery('folio_fr', ${prefix}) as query),
        hits as (
          select p.id, p.content_text, p.updated_at, ts_rank(p.search, q.query) as rank,
            (unaccent(p.title) ilike unaccent(${like})) as in_title
          from pages p, q
          where p.team_id = ${teamId} and p.deleted_at is null
            and (p.search @@ q.query or unaccent(p.title) ilike unaccent(${like}))
          order by in_title desc, rank desc, p.updated_at desc limit 30
        )
        select h.id, case when to_tsvector('folio_fr', left(h.content_text, 100000)) @@ q.query
          then ts_headline('folio_fr', left(h.content_text, 100000), q.query,
            ${'StartSel="\u0001", StopSel="\u0002", MaxFragments=1, MaxWords=22, MinWords=8'})
          else left(h.content_text, 140) end as snippet
        from hits h, q order by h.in_title desc, h.rank desc, h.updated_at desc`)
      return result.rows
    },

    async create(input: NewPage): Promise<PageSummary> {
      await lockTree()
      const parentId = input.parentId ?? null
      if (parentId) await getLive(parentId)
      const [row] = await tx.insert(pages).values({
        ...input, parentId, teamId, position: await nextPosition(parentId),
      }).onConflictDoNothing({ target: pages.id }).returning(summary)
      if (row) return row
      if (!input.id) throw new NotFoundError()
      return getLive(input.id)
    },

    async update(id: string, patch: { title?: string, icon?: string, color?: string, fullWidth?: boolean, coverPosition?: number }): Promise<PageSummary> {
      const [row] = await tx.update(pages).set({ ...patch, updatedAt: new Date() })
        .where(and(own(id), isNull(pages.deletedAt))).returning(summary)
      if (!row) throw new NotFoundError()
      return row
    },

    /**
     * Sets or removes the cover. The file must have been uploaded on this page.
     * Returns the S3 key of the replaced file, to remove after commit, unless a page still shows it.
     */
    async setCover(id: string, fileId: string | null): Promise<{ page: PageSummary, orphan: string | null }> {
      const [current] = await tx.select({ coverFileId: pages.coverFileId }).from(pages)
        .where(and(own(id), isNull(pages.deletedAt))).for('update')
      if (!current) throw new NotFoundError()
      if (fileId) {
        const [file] = await tx.select({ id: files.id }).from(files)
          .where(and(eq(files.teamId, teamId), eq(files.id, fileId), eq(files.pageId, id), isNotNull(files.uploadedAt)))
        if (!file) throw new NotFoundError()
      }
      const previous = current.coverFileId
      const [page] = await tx.update(pages)
        .set({ coverFileId: fileId, ...(previous === fileId ? {} : { coverPosition: 50 }), updatedAt: new Date() })
        .where(own(id)).returning(summary)
      if (!previous || previous === fileId) return { page: page!, orphan: null }
      const [shown] = await tx.select({ id: pages.id }).from(pages)
        .where(and(eq(pages.teamId, teamId), sql`${pages.contentJson}::text like ${`%${previous}%`}`)).limit(1)
      if (shown) return { page: page!, orphan: null }
      const [removed] = await tx.delete(files).where(and(eq(files.teamId, teamId), eq(files.id, previous))).returning({ s3Key: files.s3Key })
      return { page: page!, orphan: removed?.s3Key ?? null }
    },

    /** Moves a page under `parentId`, at `index` among its new siblings. */
    async move(id: string, parentId: string | null, index: number): Promise<void> {
      await lockTree()
      await getLive(id)
      if (parentId) {
        await getLive(parentId)
        if ((await descendants(id)).includes(parentId)) throw new ConflictError('page_cycle')
      }
      const rows = await tx.select({ id: pages.id }).from(pages).where(siblings(parentId))
        .orderBy(asc(pages.position), asc(pages.createdAt))
      const order = rows.map(r => r.id).filter(other => other !== id)
      order.splice(Math.max(0, Math.min(index, order.length)), 0, id)
      for (const [position, pageId] of order.entries()) {
        await tx.update(pages).set(pageId === id ? { position, parentId } : { position }).where(own(pageId))
      }
    },

    /** Trashes a page and its live descendants with one shared timestamp, so restore brings back the same set. */
    async trash(id: string): Promise<string[]> {
      await lockTree()
      await getLive(id)
      const ids = await descendants(id)
      const rows = await tx.update(pages).set({ deletedAt: new Date() })
        .where(and(eq(pages.teamId, teamId), inArray(pages.id, ids), isNull(pages.deletedAt)))
        .returning({ id: pages.id })
      await handOverDatabases(tx, teamId, rows.map(r => r.id))
      return rows.map(r => r.id)
    },

    /** Only the roots of each deletion: pages whose parent was not deleted along with them. */
    async listTrash(): Promise<PageSummary[]> {
      const rows = await tx.select(summary).from(pages)
        .where(and(eq(pages.teamId, teamId), isNotNull(pages.deletedAt)))
        .orderBy(desc(pages.deletedAt))
      const byId = new Map(rows.map(r => [r.id, r]))
      return rows.filter((r) => {
        const parent = r.parentId ? byId.get(r.parentId) : undefined
        return parent?.deletedAt?.getTime() !== r.deletedAt!.getTime()
      })
    },

    async restore(id: string): Promise<void> {
      await lockTree()
      const page = await get(id)
      if (!page.deletedAt) throw new NotFoundError()
      const parent = page.parentId ? await get(page.parentId) : null
      const ids = await descendants(id)
      await tx.update(pages).set({ deletedAt: null })
        .where(and(eq(pages.teamId, teamId), inArray(pages.id, ids), eq(pages.deletedAt, page.deletedAt)))
      const parentId = parent && !parent.deletedAt ? parent.id : null
      const position = await nextPosition(parentId)
      await tx.update(pages).set({ parentId, position }).where(own(id))
    },

    /**
     * Permanently deletes a trashed page and its subtree; returns the S3 keys to remove after commit.
     * A file still shown by a page outside the subtree (copied block) is handed over to that page.
     */
    async purge(id: string): Promise<string[]> {
      await lockTree()
      const page = await get(id)
      if (!page.deletedAt) throw new NotFoundError()
      const ids = await descendants(id)
      // Databases first: those that move away keep the files their rows show.
      await handOverDatabases(tx, teamId, ids)
      const owned = await tx.select({ id: files.id, s3Key: files.s3Key }).from(files)
        .where(and(eq(files.teamId, teamId), inArray(files.pageId, ids)))
      const orphans: string[] = []
      for (const file of owned) {
        const [heir] = await tx.select({ id: pages.id }).from(pages).where(and(
          eq(pages.teamId, teamId),
          sql`${pages.id} not in ${ids}`,
          sql`${pages.contentJson}::text like ${`%${file.id}%`}`,
        )).limit(1)
        // A version of another page may show it too: restoring it must find the file.
        const [inVersion] = heir ? [] : await tx.select({ id: pageVersions.pageId }).from(pageVersions).where(and(
          eq(pageVersions.teamId, teamId),
          sql`${pageVersions.pageId} not in ${ids}`,
          sql`${pageVersions.contentJson}::text like ${`%${file.id}%`}`,
        )).limit(1)
        const heirId = heir?.id ?? inVersion?.id ?? await databaseShowingFile(tx, teamId, file.id, ids)
        if (heirId) await tx.update(files).set({ pageId: heirId }).where(and(eq(files.teamId, teamId), eq(files.id, file.id)))
        else orphans.push(file.s3Key)
      }
      await tx.delete(pages).where(own(id))
      return orphans
    },

    /** A live page and, when asked, its live descendants: parents first, in the order of the tree. */
    async branch(id: string, withChildren: boolean): Promise<PageSummary[]> {
      const root = await getLive(id)
      if (!withChildren) return [root]
      const rows = await tx.select(summary).from(pages)
        .where(and(eq(pages.teamId, teamId), inArray(pages.id, await descendants(id)), isNull(pages.deletedAt)))
        .orderBy(asc(pages.position), asc(pages.createdAt))
      // A live page below a trashed one is not part of the branch.
      const out = [root]
      for (let i = 0; i < out.length; i++) out.push(...rows.filter(row => row.parentId === out[i]!.id))
      return out
    },

    async contentJson(id: string): Promise<Record<string, unknown>> {
      const [row] = await tx.select({ contentJson: pages.contentJson }).from(pages).where(and(own(id), isNull(pages.deletedAt)))
      if (!row) throw new NotFoundError()
      return row.contentJson
    },

    async loadContent(id: string): Promise<Uint8Array> {
      const [row] = await tx.select({ ydoc: pages.ydoc }).from(pages).where(own(id))
      if (!row) throw new NotFoundError()
      return row.ydoc
    },

    async storeContent(id: string, content: PageContent): Promise<void> {
      const rows = await tx.update(pages).set({ ...content, updatedAt: new Date() }).where(own(id)).returning({ id: pages.id })
      if (!rows.length) throw new NotFoundError()
    },
  }
}

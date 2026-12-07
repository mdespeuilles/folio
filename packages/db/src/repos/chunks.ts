import { and, eq, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { pageChunks, pages } from '../schema.ts'

/** A live page whose passages are missing, outdated or from another model. */
export interface StalePage { id: string, title: string, contentText: string, sourceHash: string }
export interface Chunk { content: string, embedding: number[] }
/** The passage of a page closest to the query; score is the cosine similarity. */
export interface SimilarPage { pageId: string, content: string, score: number }
/** A passage close to the query, with its place in the page. */
export interface Passage extends SimilarPage { position: number }

/** Passages of pages and their embeddings: semantic search. Computed outside, stored and searched here. */
export function chunksRepo(tx: Tx, teamId: string) {
  return {
    async stale(model: string, limit: number): Promise<StalePage[]> {
      const result = await tx.execute<{ id: string, title: string, content_text: string, source_hash: string }>(sql`
        select p.id, p.title, p.content_text, page_source_hash(p.title, p.content_text) as source_hash
        from pages p
        where p.team_id = ${teamId} and p.deleted_at is null and not exists (
          select 1 from page_chunks c
          where c.team_id = p.team_id and c.page_id = p.id and c.position = 0
            and c.model = ${model} and c.source_hash = page_source_hash(p.title, p.content_text))
        order by p.updated_at desc limit ${limit}`)
      return result.rows.map(row => ({ id: row.id, title: row.title, contentText: row.content_text, sourceHash: row.source_hash }))
    },

    /** Replaces every passage of the page. A page removed meanwhile is skipped; one edited meanwhile is redone on the next pass. */
    async replace(pageId: string, sourceHash: string, model: string, chunks: Chunk[]): Promise<void> {
      const [page] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, pageId))).for('update')
      if (!page) return
      await tx.delete(pageChunks).where(and(eq(pageChunks.teamId, teamId), eq(pageChunks.pageId, pageId)))
      if (chunks.length) {
        await tx.insert(pageChunks).values(chunks.map((chunk, position) => ({
          teamId, pageId, position, content: chunk.content, sourceHash, model, embedding: chunk.embedding,
        })))
      }
    },

    /**
     * Exact search (no approximate index): each page once, through its closest passage.
     * Trashed pages and empty passages are left out.
     */
    async similar(embedding: number[], model: string, limit: number): Promise<SimilarPage[]> {
      const vector = JSON.stringify(embedding)
      const result = await tx.execute<{ page_id: string, content: string, score: number }>(sql`
        with ranked as (
          select c.page_id, c.content, c.embedding <=> ${vector}::vector as distance
          from page_chunks c
          join pages p on p.team_id = c.team_id and p.id = c.page_id and p.deleted_at is null
          where c.team_id = ${teamId} and c.model = ${model} and c.content <> ''
        ),
        -- A zero vector has no direction: its distance is NaN, which Postgres sorts after every number.
        best as (select distinct on (page_id) page_id, content, distance from ranked where distance <> 'NaN' order by page_id, distance)
        select page_id, content, 1 - distance as score from best order by distance limit ${limit}`)
      return result.rows.map(row => ({ pageId: row.page_id, content: row.content, score: Number(row.score) }))
    },

    /** The passages closest to the query, at most `perPage` of each page: the sources of the assistant. */
    async passages(embedding: number[], model: string, options: { limit: number, perPage: number }): Promise<Passage[]> {
      const vector = JSON.stringify(embedding)
      const result = await tx.execute<{ page_id: string, position: number, content: string, score: number }>(sql`
        with ranked as (
          select c.page_id, c.position, c.content, c.embedding <=> ${vector}::vector as distance
          from page_chunks c
          join pages p on p.team_id = c.team_id and p.id = c.page_id and p.deleted_at is null
          where c.team_id = ${teamId} and c.model = ${model} and c.content <> ''
        ),
        numbered as (
          select *, row_number() over (partition by page_id order by distance) as rank
          from ranked where distance <> 'NaN'
        )
        select page_id, position, content, 1 - distance as score from numbered
        where rank <= ${options.perPage} order by distance limit ${options.limit}`)
      return result.rows.map(row => ({ pageId: row.page_id, position: Number(row.position), content: row.content, score: Number(row.score) }))
    },
  }
}

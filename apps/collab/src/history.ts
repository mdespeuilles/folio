import { contentHash, type Database, type VersionAuthor, type VersionKind } from '@folio/db'
import type { CollabAgent } from '@folio/db/collab-token'
import { deriveContent } from '@folio/editor'
import type * as Y from 'yjs'

/** Writing that pauses this long ends a session: what the page said then becomes a version. */
export const SESSION_GAP_MS = 10 * 60_000
/** During a long session, one version this often. */
export const SESSION_STEP_MS = 30 * 60_000

export interface Writer { userId: string, name: string, agent?: CollabAgent }
interface Snapshot { json: Record<string, unknown>, hash: string, at: number }
interface PageHistory {
  teamId: string
  pageId: string
  /** What was last saved, and who wrote it since the last version. */
  stored: Snapshot
  storedAuthors: Map<string, VersionAuthor>
  /** Who wrote since the last save. */
  fresh: Map<string, VersionAuthor>
  lastVersion: { hash: string, at: number } | null
  openedAt: number
  queue: Promise<unknown>
}

const snapshot = (json: Record<string, unknown>, at = Date.now()): Snapshot => ({ json, hash: contentHash(json), at })
/** A new page: nothing worth keeping. */
const isBlank = (json: Record<string, unknown>) => {
  const blocks = (json.content ?? []) as { type?: string, content?: unknown[] }[]
  return blocks.every(block => block.type === 'paragraph' && !block.content?.length)
}
const key = (writer: Writer) => `${writer.userId}:${writer.agent ?? ''}`
const author = (writer: Writer): VersionAuthor => ({ id: writer.userId, name: writer.name, ...(writer.agent && { agent: writer.agent }) })

/**
 * Versions are taken by the collab server, through which every change goes: people's tabs, the MCP, restores.
 * A failure here is logged, never passed on: saving the page matters more than its history.
 */
export function createHistory(database: Database, now = () => Date.now()) {
  const pages = new Map<string, PageHistory>()

  /** One step at a time per page: saves and programs can arrive together. */
  function run(page: PageHistory, step: () => Promise<void>): Promise<void> {
    const next = page.queue.then(step).catch(error => console.error(`[collab] history of page ${page.pageId}:`, (error as Error).message))
    page.queue = next
    return next
  }

  async function record(page: PageHistory, state: Snapshot, kind: VersionKind, authors: Iterable<VersionAuthor>, at?: number) {
    if (page.lastVersion?.hash === state.hash) return
    const id = await database.withTeam(page.teamId, ({ versions }) => versions.add(page.pageId, { contentJson: state.json, kind, authors: [...authors], ...(at && { createdAt: new Date(at) }) }))
    if (id) page.lastVersion = { hash: state.hash, at: at ?? now() }
  }

  return {
    async loaded(documentName: string, teamId: string, pageId: string, document: Y.Doc, updatedAt: Date) {
      const lastVersion = await database.withTeam(teamId, ({ versions }) => versions.latest(pageId)).catch(() => null)
      pages.set(documentName, {
        teamId, pageId, stored: snapshot(deriveContent(document).contentJson, updatedAt.getTime()), storedAuthors: new Map(), fresh: new Map(),
        lastVersion: lastVersion && { hash: lastVersion.hash, at: lastVersion.createdAt.getTime() }, openedAt: now(), queue: Promise.resolve(),
      })
    },

    changed(documentName: string, writer: Writer | undefined) {
      if (writer) pages.get(documentName)?.fresh.set(key(writer), author(writer))
    },

    /** Called with what is about to be saved. */
    stored(documentName: string, json: Record<string, unknown>): Promise<void> {
      const page = pages.get(documentName)
      if (!page) return Promise.resolve()
      return run(page, async () => {
        const current = snapshot(json, now())
        if (current.hash !== page.stored.hash) {
          if (current.at - page.stored.at >= SESSION_GAP_MS) {
            // Back after a pause: what the page said before is kept as it was, at the time it was.
            await record(page, page.stored, 'auto', page.storedAuthors.values(), page.stored.at)
            page.storedAuthors.clear()
          }
          else if (current.at - Math.max(page.lastVersion?.at ?? 0, page.openedAt) >= SESSION_STEP_MS) {
            await record(page, current, 'auto', [...page.storedAuthors.values(), ...page.fresh.values()])
            page.storedAuthors.clear()
            page.fresh.clear()
          }
        }
        for (const [id, value] of page.fresh) page.storedAuthors.set(id, value)
        page.fresh.clear()
        page.stored = current
      })
    },

    /** A program is about to write: what people wrote until now is kept first. */
    programConnected(documentName: string, document: Y.Doc): Promise<void> {
      const page = pages.get(documentName)
      if (!page) return Promise.resolve()
      return run(page, async () => {
        for (const [id, value] of page.fresh) page.storedAuthors.set(id, value)
        page.fresh.clear()
        const current = deriveContent(document).contentJson
        if (isBlank(current)) return
        await record(page, snapshot(current, now()), 'before', page.storedAuthors.values())
        page.storedAuthors.clear()
      })
    },

    /** And what it wrote, as soon as it is done. */
    programDisconnected(documentName: string, document: Y.Doc, writer: Writer): Promise<void> {
      const page = pages.get(documentName)
      if (!page) return Promise.resolve()
      return run(page, async () => {
        const authors = new Map([...page.storedAuthors, ...page.fresh])
        if (!authors.has(key(writer))) authors.set(key(writer), author(writer))
        await record(page, snapshot(deriveContent(document).contentJson, now()), writer.agent === 'restore' ? 'restored' : 'auto', authors.values())
        page.storedAuthors.clear()
        page.fresh.clear()
      })
    },

    async unloaded(documentName: string) {
      await pages.get(documentName)?.queue
      pages.delete(documentName)
    },
  }
}

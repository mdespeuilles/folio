import { Server } from '@hocuspocus/server'
import { type Database, NotFoundError, type TeamRole } from '@folio/db'
import { type CollabAgent, parseCollabDocumentName, verifyCollabToken } from '@folio/db/collab-token'
import { deriveContent } from '@folio/editor'
import * as Y from 'yjs'
import { createHistory } from './history.ts'

export interface CollabContext { userId: string, name: string, agent?: CollabAgent, teamId: string, pageId: string, role: TeamRole }
export interface CollabOptions { port: number, address?: string, secret: string, database: Database, debounce?: number }

const STORE_RETRIES_MS = [500, 2000, 5000, 10_000]
/** The only stateless messages relayed between tabs: "page metadata changed" and "this database changed", reload it. */
const RELAYED = /^(?:meta-changed|database-changed:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/

export function createCollabServer({ port, address, secret, database, debounce = 2000 }: CollabOptions) {
  const target = (documentName: string) => {
    const parsed = parseCollabDocumentName(documentName)
    if (!parsed) throw new Error('invalid document name')
    return parsed
  }
  const history = createHistory(database)

  return new Server<CollabContext>({
    port,
    address,
    quiet: true,
    debounce,
    maxDebounce: 10_000,
    // The last tab closing triggers the pending save at once.
    unloadImmediately: true,
    websocketOptions: { maxPayload: 16 * 1024 * 1024 },

    async onRequest({ request, response }) {
      if (request.url !== '/health') return
      const healthy = await database.ping().then(() => true, () => false)
      response.writeHead(healthy ? 200 : 503, { 'Content-Type': 'text/plain' }).end(healthy ? 'ok' : 'database unavailable')
      throw null // handled: stops the default response
    },

    async onAuthenticate({ documentName, token, connectionConfig }) {
      const { teamId, pageId } = target(documentName)
      const claims = verifyCollabToken(token, secret)
      if (!claims || claims.teamId !== teamId || claims.pageId !== pageId) throw new Error('forbidden')

      // The token is not enough: membership and page ownership are checked in the database.
      const membership = await database.accounts.membership(claims.userId, { id: teamId })
      // Guests will only reach pages shared with them (step 7): none exist yet.
      if (!membership || membership.role === 'guest') throw new Error('forbidden')
      const page = await database.withTeam(teamId, team => team.pages.get(pageId))
      connectionConfig.readOnly = claims.readOnly || page.deletedAt !== null
      const user = await database.accounts.getUser(claims.userId)
      return { userId: claims.userId, name: user?.name ?? '', ...(claims.agent && { agent: claims.agent }), teamId, pageId, role: membership.role }
    },

    async onLoadDocument({ documentName, document }) {
      const { teamId, pageId } = target(documentName)
      const page = await database.withTeam(teamId, async team => ({ ydoc: await team.pages.loadContent(pageId), ...(await team.pages.get(pageId)) }))
      Y.applyUpdate(document, page.ydoc)
      await history.loaded(documentName, teamId, pageId, document, new Date(page.updatedAt))
    },

    async onChange({ documentName, context }) {
      history.changed(documentName, context?.userId ? { userId: context.userId, name: context.name, agent: context.agent } : undefined)
    },

    async connected({ documentName, context, instance }) {
      const document = instance.documents.get(documentName)
      if (context.agent && document) await history.programConnected(documentName, document)
    },

    async onDisconnect({ documentName, context, document }) {
      if (context?.agent) await history.programDisconnected(documentName, document, { userId: context.userId, name: context.name, agent: context.agent })
    },

    async afterUnloadDocument({ documentName }) {
      await history.unloaded(documentName)
    },

    async onStoreDocument({ documentName, document }) {
      const { teamId, pageId } = target(documentName)
      for (let attempt = 0; ; attempt++) {
        try {
          const content = deriveContent(document)
          if (attempt === 0) await history.stored(documentName, content.contentJson)
          await database.withTeam(teamId, team => team.pages.storeContent(pageId, content))
          return
        }
        catch (error) {
          // The page was permanently deleted while open: nothing left to save.
          if (error instanceof NotFoundError) return
          const delay = STORE_RETRIES_MS[attempt]
          if (delay === undefined) throw error
          console.error(`[collab] store failed for page ${pageId}, retrying in ${delay} ms`, (error as Error).message)
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }
    },

    async onStateless({ payload, document, connection }) {
      if (RELAYED.test(payload) && !connection.readOnly) document.broadcastStateless(payload, peer => peer !== connection)
    },
  })
}

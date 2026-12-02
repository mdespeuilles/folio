import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import type { Membership } from '@folio/db'
import { type CollabAgent, collabDocumentName, signCollabToken } from '@folio/db/collab-token'
import * as Y from 'yjs'

const TIMEOUT_MS = 8000

export interface LiveDocument { doc: Y.Doc, notify: (message: string) => void }

/**
 * Opens a page the way a tab does, through the collab server: what is read is what people see right now,
 * and what is written reaches the open tabs. Resolves once the server has everything.
 * A program that writes says so (`agent`): the page is kept in its history before, and after.
 */
export async function withLiveDocument<T>(ctx: { userId: string, team: Pick<Membership, 'id' | 'role'> }, pageId: string, run: (live: LiveDocument) => T | Promise<T>, agent?: CollabAgent): Promise<T> {
  // Never the address of the browser when the servers share a network (Docker).
  const url = process.env.COLLAB_INTERNAL_URL || requiredEnv('NUXT_PUBLIC_COLLAB_URL')
  const doc = new Y.Doc()
  const socket = new HocuspocusProviderWebsocket({ url, maxAttempts: 3 })
  const claims = { userId: ctx.userId, teamId: ctx.team.id, pageId, role: ctx.team.role, readOnly: false, ...(agent && { agent }) }
  let fail!: (error: Error) => void
  const failed = new Promise<never>((_, reject) => { fail = reject })
  failed.catch(() => {})
  let synced!: () => void
  const ready = new Promise<void>((resolve) => { synced = resolve })
  let saved = () => {}
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name: collabDocumentName(ctx.team.id, pageId),
    document: doc,
    token: () => signCollabToken(claims, useCollabSecret()),
    onSynced: () => synced(),
    onUnsyncedChanges: ({ number }) => { if (number === 0) saved() },
    onAuthenticationFailed: () => fail(notFound()),
  })
  const timeout = setTimeout(() => fail(apiError(503, 'collab_unavailable')), TIMEOUT_MS)
  try {
    provider.attach()
    await Promise.race([ready, failed])
    const result = await run({ doc, notify: message => provider.sendStateless(message) })
    if (provider.hasUnsyncedChanges) {
      await Promise.race([new Promise<void>((resolve) => {
        saved = resolve
        if (!provider.hasUnsyncedChanges) resolve()
      }), failed])
    }
    return result
  }
  finally {
    clearTimeout(timeout)
    provider.destroy()
    socket.destroy()
    doc.destroy()
  }
}

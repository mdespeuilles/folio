import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { SCHEMA_VERSION } from '@folio/editor'
import * as Y from 'yjs'

export type SyncStatus = 'connecting' | 'saving' | 'saved' | 'offline' | 'denied' | 'outdated'

interface OpenDocument { doc: Y.Doc, provider: HocuspocusProvider, status: Ref<SyncStatus>, synced: Ref<boolean>, readOnly: Ref<boolean>, users: number, metaListeners: Set<() => void>, messageListeners: Set<(payload: string) => void> }

// Client only: documents outlive the component that opened them while they still have unsent changes.
const documents = new Map<string, OpenDocument>()
let socket: HocuspocusProviderWebsocket | undefined
let guarded = false

function guardUnload() {
  if (guarded) return
  guarded = true
  window.addEventListener('beforeunload', (event) => {
    if ([...documents.values()].some(entry => entry.provider.hasUnsyncedChanges)) event.preventDefault()
  })
}

export function openPageDocument(team: string, pageId: string, collabUrl: string) {
  const key = `${team}/${pageId}`
  let entry = documents.get(key)
  if (!entry) {
    guardUnload()
    socket ??= new HocuspocusProviderWebsocket({ url: collabUrl })
    const doc = new Y.Doc()
    const status = ref<SyncStatus>('connecting')
    const synced = ref(false)
    const readOnly = ref(false)
    const metaListeners = new Set<() => void>()
    const messageListeners = new Set<(payload: string) => void>()
    const MAX_DENIALS = 5
    let denials = 0
    let closed = false
    // Network and server errors are retried for as long as it takes; only a real refusal (401, 403, 404) is final.
    const fetchToken = async (): Promise<string> => {
      for (let delay = 1000; ; delay = Math.min(delay * 2, 15_000)) {
        try {
          return (await $fetch<{ token: string }>(`/api/t/${team}/pages/${pageId}/collab-token`, { method: 'POST', body: { schemaVersion: SCHEMA_VERSION } })).token
        }
        catch (error) {
          const code = (error as { statusCode?: number }).statusCode ?? 0
          if (code === 409) status.value = 'outdated'
          if (closed || [401, 403, 404, 409].includes(code)) throw error
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }
    }
    const update = () => {
      if (status.value === 'denied' || status.value === 'outdated') return
      const connected = socket!.status === 'connected'
      status.value = !connected ? (synced.value ? 'offline' : 'connecting') : provider.hasUnsyncedChanges ? 'saving' : synced.value ? 'saved' : 'connecting'
    }
    const teamId = useMe().me.value?.teams.find(item => item.slug === team)?.id
    const provider = new HocuspocusProvider({
      websocketProvider: socket,
      name: `team:${teamId}:page:${pageId}`,
      document: doc,
      // A fresh short-lived token for every (re)connection.
      token: fetchToken,
      onSynced: () => { synced.value = true; denials = 0; update() },
      onUnsyncedChanges: update,
      onAuthenticated: ({ scope }) => { readOnly.value = scope === 'readonly' },
      onAuthenticationFailed: () => {
        // The collab server also refuses while its database is unreachable: try again before giving up.
        if (closed || status.value === 'outdated') return
        if (++denials > MAX_DENIALS) { status.value = 'denied'; return }
        setTimeout(() => {
          if (!closed && socket!.status === 'connected') provider.onOpen(new Event('open'))
        }, denials * 1500)
      },
      onDestroy: () => { closed = true },
      onStatus: update,
      onStateless: ({ payload }) => { 
        if (payload === 'meta-changed') metaListeners.forEach(listener => listener())
        else messageListeners.forEach(listener => listener(payload))
      },
    })
    provider.attach()
    entry = { doc, provider, status, synced, readOnly, users: 0, metaListeners, messageListeners }
    documents.set(key, entry)
  }
  const current = entry
  current.users++

  const release = () => {
    if (--current.users > 0) return
    const close = () => {
      if (current.users > 0 || current.provider.hasUnsyncedChanges || documents.get(key) !== current) return
      documents.delete(key)
      current.provider.destroy()
      current.doc.destroy()
    }
    // Unsent changes: keep the connection until the server has them.
    if (current.provider.hasUnsyncedChanges) current.provider.on('unsyncedChanges', close)
    else close()
  }
  return { ...current, release }
}

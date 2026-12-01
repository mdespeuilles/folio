import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { afterEach, beforeAll, expect, inject, it } from 'vitest'
import { SCHEMA_VERSION } from '../../packages/editor/src/index.ts'
import { collabDocumentName, signCollabToken } from '../../packages/db/src/collab-token.ts'
import { createDatabase } from '../../packages/db/src/index.ts'
import { ApiClient } from '../support/client.ts'

const secret = inject('collabSecret')
let a: ApiClient
let b: ApiClient
let pageA: string
let pageB: string
beforeAll(async () => {
  a = await ApiClient.register(inject('baseUrl'), 'ana')
  b = await ApiClient.register(inject('baseUrl'), 'bob')
  pageA = (await a.request('POST', a.api('/pages'), {})).data.id
  pageB = (await b.request('POST', b.api('/pages'), {})).data.id
})

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach(fn => fn()))

function connect(name: string, token: string) {
  const websocketProvider = new HocuspocusProviderWebsocket({ url: inject('collabUrl') })
  const document = new Y.Doc()
  let resolve!: (value: 'synced' | 'denied') => void
  const result = new Promise<'synced' | 'denied'>((r) => { resolve = r })
  const provider = new HocuspocusProvider({
    websocketProvider, name, document, token, onSynced: () => resolve('synced'), onAuthenticationFailed: () => resolve('denied'),
  })
  provider.attach()
  cleanups.push(() => { provider.destroy(); websocketProvider.destroy() })
  return { document, provider, result }
}
const token = (client: ApiClient, teamId: string, pageId: string, options: { readOnly?: boolean, secret?: string, ttl?: number } = {}) =>
  signCollabToken({ userId: client.user.id, teamId, pageId, role: 'owner', readOnly: options.readOnly ?? false }, options.secret ?? secret, options.ttl)

it('accepts a member with the token issued by the API', async () => {
  const { data } = await a.request('POST', a.api(`/pages/${pageA}/collab-token`), { schemaVersion: SCHEMA_VERSION })
  const { result, document } = connect(data.name, data.token)
  expect(await result).toBe('synced')
  expect(document.getXmlFragment('default').length).toBe(1)
})

it('refuses everything else', async () => {
  const nameB = collabDocumentName(b.team.id, pageB)
  const attempts: Record<string, [string, string]> = {
    'token of A on a document of B': [nameB, token(a, a.team.id, pageA)],
    'forged claims: A pretends to be in team B': [nameB, token(a, b.team.id, pageB)],
    'page of B under the team of A': [collabDocumentName(a.team.id, pageB), token(a, a.team.id, pageB)],
    'token for another page of the same team': [collabDocumentName(a.team.id, pageA), token(a, a.team.id, pageB)],
    'wrong signature': [collabDocumentName(a.team.id, pageA), token(a, a.team.id, pageA, { secret: 'x'.repeat(32) })],
    'expired': [collabDocumentName(a.team.id, pageA), token(a, a.team.id, pageA, { ttl: -1 })],
    'no token': [nameB, 'nope'],
    'invalid document name': ['anything', token(a, a.team.id, pageA)],
  }
  for (const [label, [name, value]] of Object.entries(attempts)) {
    const { result, document } = connect(name, value)
    expect(await result, label).toBe('denied')
    expect(document.store.clients.size, label).toBe(0)
  }
})

it('a read-only connection cannot change the document', async () => {
  const name = collabDocumentName(a.team.id, pageA)
  const reader = connect(name, token(a, a.team.id, pageA, { readOnly: true }))
  const writer = connect(name, token(a, a.team.id, pageA))
  await Promise.all([reader.result, writer.result])
  reader.document.getMap('meta').set('pirate', true)
  writer.document.getMap('meta').set('ok', true)
  await expect.poll(() => reader.document.getMap('meta').get('ok')).toBe(true)
  expect(writer.document.getMap('meta').has('pirate')).toBe(false)
})

it('stores the document and its derived content, scoped to the team', async () => {
  const name = collabDocumentName(a.team.id, pageA)
  const { document, provider, result } = connect(name, token(a, a.team.id, pageA))
  await result
  const paragraph = document.getXmlFragment('default').get(0) as Y.XmlElement
  paragraph.insert(0, [new Y.XmlText('Bonjour la collab')])
  await expect.poll(() => provider.hasUnsyncedChanges).toBe(false)
  provider.destroy() // the last client leaving triggers the save
  const database = createDatabase(inject('databaseUrl'))
  await expect.poll(async () => {
    const ydoc = await database.withTeam(a.team.id, t => t.pages.loadContent(pageA))
    const doc = new Y.Doc()
    Y.applyUpdate(doc, ydoc)
    return doc.getXmlFragment('default').toString()
  }, { timeout: 8000 }).toContain('Bonjour la collab')
  await database.close()
})

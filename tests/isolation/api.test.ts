import { globSync } from 'node:fs'
import { beforeAll, describe, expect, inject, it } from 'vitest'
import { createDatabase } from '../../packages/db/src/index.ts'
import { ApiClient } from '../support/client.ts'

const baseUrl = inject('baseUrl')
const ROUTES_DIR = new URL('../../apps/web/server/api/t/[team]/', import.meta.url).pathname
let a: ApiClient
let b: ApiClient
let page: string
let trashed: string
let file: string
let version: string
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

beforeAll(async () => {
  a = await ApiClient.register(baseUrl, 'alice')
  b = await ApiClient.register(baseUrl, 'bob')
  page = (await b.request('POST', b.api('/pages'), { title: 'Secret de B' })).data.id
  trashed = (await b.request('POST', b.api('/pages'), { title: 'Jetée' })).data.id
  const db = createDatabase(inject('databaseUrl'))
  version = (await db.withTeam(b.team.id, ({ versions }) => versions.add(page, { contentJson: { type: 'doc', content: [] }, kind: 'auto', authors: [] })))!
  await db.close()
  await b.request('DELETE', b.api(`/pages/${trashed}`))
  const created = await b.request('POST', b.api('/files'), { pageId: page, filename: 'a.png', mime: 'image/png', size: png.length })
  file = created.data.id
  const put = await fetch(created.data.uploadUrl, { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } })
  expect(put.status).toBe(200)
  expect((await b.request('POST', b.api(`/files/${file}/confirm`))).status).toBe(200)
  const base = await b.request('POST', b.api('/databases'), { ...newDatabase(), title: 'Secret de B', pageId: page })
  expect(base.status).toBe(200)
  database = base.data.id
  await b.request('POST', b.api('/tokens'), { name: 'Jeton de B', write: true })
  token = (await b.request('GET', b.api('/tokens'))).data[0].id
  expect((await b.request('POST', b.api(`/databases/${database}/rows`), { id: ROW, values: { [FIELD]: 'Secret de B' } })).status).toBe(200)
})

let database: string
let token: string
const [FIELD, STATUS, VIEW, ROW] = Array.from({ length: 4 }, () => crypto.randomUUID()) as [string, string, string, string]
const OPTIONS = ['À faire', 'Terminé'].map((name, i) => ({ id: crypto.randomUUID(), name, color: i ? 'green' : 'gray' }))
const view = (id: string) => ({ id, name: 'Tableau', type: 'table', filter: { match: 'all', conditions: [] }, sorts: [], hidden: [], widths: {}, summaries: {} })
const newDatabase = () => ({
  id: crypto.randomUUID(), title: 'Projets', views: [view(VIEW)],
  fields: [{ id: FIELD, name: 'Nom', type: 'text' }, { id: STATUS, name: 'Statut', type: 'select', options: OPTIONS }],
})

/** One entry per business route. The `covers every route` test fails when one is missing. */
const routes: Record<string, { method: string, path: () => string, body?: () => unknown }> = {
  'activate.post.ts': { method: 'POST', path: () => '/activate' },
  'pages/index.get.ts': { method: 'GET', path: () => '/pages' },
  'pages/index.post.ts': { method: 'POST', path: () => '/pages', body: () => ({ title: 'intrus', parentId: page }) },
  'pages/[id]/index.get.ts': { method: 'GET', path: () => `/pages/${page}` },
  'pages/[id]/index.patch.ts': { method: 'PATCH', path: () => `/pages/${page}`, body: () => ({ title: 'pirate', fullWidth: true }) },
  'pages/[id]/share.get.ts': { method: 'GET', path: () => `/pages/${page}/share` },
  'pages/[id]/share.put.ts': { method: 'PUT', path: () => `/pages/${page}/share`, body: () => ({ enabled: true }) },
  'pages/[id]/share.delete.ts': { method: 'DELETE', path: () => `/pages/${page}/share` },
  'pages/[id]/cover.put.ts': { method: 'PUT', path: () => `/pages/${page}/cover`, body: () => ({ fileId: null }) },
  'pages/[id]/index.delete.ts': { method: 'DELETE', path: () => `/pages/${page}` },
  'pages/[id]/move.post.ts': { method: 'POST', path: () => `/pages/${page}/move`, body: () => ({ parentId: null, index: 0 }) },
  'pages/[id]/versions/index.get.ts': { method: 'GET', path: () => `/pages/${page}/versions` },
  'pages/[id]/versions/[version]/index.get.ts': { method: 'GET', path: () => `/pages/${page}/versions/${version}` },
  'pages/[id]/versions/[version]/restore.post.ts': { method: 'POST', path: () => `/pages/${page}/versions/${version}/restore` },
  'pages/[id]/versions/checkpoint.post.ts': { method: 'POST', path: () => `/pages/${page}/versions/checkpoint` },
  'pages/[id]/collab-token.post.ts': { method: 'POST', path: () => `/pages/${page}/collab-token` },
  'members/index.get.ts': { method: 'GET', path: () => '/members' },
  'databases/index.get.ts': { method: 'GET', path: () => '/databases' },
  'databases/index.post.ts': { method: 'POST', path: () => '/databases', body: () => ({ ...newDatabase(), pageId: page }) },
  'databases/[id]/index.get.ts': { method: 'GET', path: () => `/databases/${database}` },
  'databases/[id]/index.patch.ts': { method: 'PATCH', path: () => `/databases/${database}`, body: () => ({ title: 'pirate' }) },
  'databases/[id]/index.delete.ts': { method: 'DELETE', path: () => `/databases/${database}` },
  'databases/[id]/row-links.get.ts': { method: 'GET', path: () => `/databases/${database}/row-links` },
  'databases/[id]/fields/index.get.ts': { method: 'GET', path: () => `/databases/${database}/fields` },
  'databases/[id]/fields/[field]/index.put.ts': { method: 'PUT', path: () => `/databases/${database}/fields/${FIELD}`, body: () => ({ field: { name: 'pirate', type: 'text' } }) },
  'databases/[id]/fields/[field]/index.delete.ts': { method: 'DELETE', path: () => `/databases/${database}/fields/${STATUS}` },
  'databases/[id]/views/[view]/index.put.ts': { method: 'PUT', path: () => `/databases/${database}/views/${VIEW}`, body: () => ({ view: { name: 'pirate', type: 'table' } }) },
  'databases/[id]/views/[view]/index.delete.ts': { method: 'DELETE', path: () => `/databases/${database}/views/${VIEW}` },
  'databases/[id]/rows/index.post.ts': { method: 'POST', path: () => `/databases/${database}/rows`, body: () => ({ id: crypto.randomUUID(), values: {} }) },
  'databases/[id]/rows/[row]/index.patch.ts': { method: 'PATCH', path: () => `/databases/${database}/rows/${ROW}`, body: () => ({ values: { [FIELD]: 'pirate' } }) },
  'databases/[id]/rows/[row]/index.delete.ts': { method: 'DELETE', path: () => `/databases/${database}/rows/${ROW}` },
  'databases/[id]/rows/[row]/incoming-links.get.ts': { method: 'GET', path: () => `/databases/${database}/rows/${ROW}/incoming-links` },
  'databases/[id]/rows/[row]/move.post.ts': { method: 'POST', path: () => `/databases/${database}/rows/${ROW}/move`, body: () => ({ afterId: null }) },
  'favorites/index.get.ts': { method: 'GET', path: () => '/favorites' },
  'favorites/[id]/index.put.ts': { method: 'PUT', path: () => `/favorites/${page}` },
  'favorites/[id]/index.delete.ts': { method: 'DELETE', path: () => `/favorites/${page}` },
  'tokens/index.get.ts': { method: 'GET', path: () => '/tokens' },
  'tokens/index.post.ts': { method: 'POST', path: () => '/tokens', body: () => ({ name: 'pirate', write: true }) },
  'tokens/[id]/index.delete.ts': { method: 'DELETE', path: () => `/tokens/${token}` },
  'connections/index.get.ts': { method: 'GET', path: () => '/connections' },
  // With the id of a real connection: oauth.test.ts.
  'connections/[id]/index.delete.ts': { method: 'DELETE', path: () => `/connections/${token}` },
  'search.get.ts': { method: 'GET', path: () => '/search?q=secret' },
  'unfurl.post.ts': { method: 'POST', path: () => '/unfurl', body: () => ({ url: 'https://example.com' }) },
  'trash/index.get.ts': { method: 'GET', path: () => '/trash' },
  'trash/[id]/restore.post.ts': { method: 'POST', path: () => `/trash/${trashed}/restore` },
  'trash/[id]/index.delete.ts': { method: 'DELETE', path: () => `/trash/${trashed}` },
  'files/index.post.ts': { method: 'POST', path: () => '/files', body: () => ({ pageId: page, filename: 'a.png', mime: 'image/png', size: 10 }) },
  'files/[id]/confirm.post.ts': { method: 'POST', path: () => `/files/${file}/confirm` },
  'files/[id]/index.get.ts': { method: 'GET', path: () => `/files/${file}` },
  'ai/index.get.ts': { method: 'GET', path: () => '/ai' },
  'ai/complete.post.ts': { method: 'POST', path: () => '/ai/complete', body: () => ({ action: 'write', instruction: 'Secret de B' }) },
  'ai/ask.post.ts': { method: 'POST', path: () => '/ai/ask', body: () => ({ messages: [{ role: 'user', content: 'Secret de B' }], pageId: page }) },
}
const listRoutes = ['pages/index.get.ts', 'trash/index.get.ts', 'activate.post.ts', 'members/index.get.ts', 'favorites/index.get.ts', 'databases/index.get.ts', 'tokens/index.get.ts', 'tokens/index.post.ts', 'connections/index.get.ts', 'search.get.ts', 'unfurl.post.ts', 'ai/index.get.ts', 'ai/complete.post.ts']

describe('isolation between teams', () => {
  it('covers every route', () => {
    expect(Object.keys(routes).sort()).toEqual(globSync('**/*.ts', { cwd: ROUTES_DIR }).sort())
  })

  for (const [name, route] of Object.entries(routes)) {
    it(`${name}: 404 through the URL of team B`, async () => {
      const { status, data } = await a.request(route.method, b.api(route.path()), route.body?.())
      expect(status).toBe(404)
      expect(JSON.stringify(data)).not.toContain('Secret de B')
    })
    if (!listRoutes.includes(name)) {
      it(`${name}: 404 for an id of team B through the URL of team A`, async () => {
        const { status } = await a.request(route.method, a.api(route.path()), route.body?.())
        expect(status).toBe(404)
      })
    }
    it(`${name}: 401 without a session`, async () => {
      expect((await new ApiClient(baseUrl).request(route.method, b.api(route.path()), route.body?.())).status).toBe(401)
    })
  }

  it('an unknown team and a foreign team answer exactly the same', async () => {
    const strip = ({ status, data }: { status: number, data: any }) => ({ status, message: data.message, data: data.data })
    expect(strip(await a.request('GET', b.api('/pages')))).toEqual(strip(await a.request('GET', '/api/t/nope-000000/pages')))
  })

  it('lists never contain the other team', async () => {
    const mine = (await a.request('POST', a.api('/pages'), { title: 'À A' })).data.id
    const { data } = await a.request('GET', a.api('/pages'))
    expect(data.map((p: { id: string }) => p.id)).toEqual([mine])
    expect((await a.request('GET', a.api('/trash'))).data).toEqual([])
    const me = (await a.request('GET', '/api/me')).data
    expect(me.teams.map((t: { id: string }) => t.id)).toEqual([a.team.id])
  })

  it('cannot move a page under a page of another team', async () => {
    const mine = (await a.request('POST', a.api('/pages'), {})).data.id
    expect((await a.request('POST', a.api(`/pages/${mine}/move`), { parentId: page, index: 0 })).status).toBe(404)
  })

  it('a cover can only be a file uploaded on the page itself', async () => {
    const mine = (await a.request('POST', a.api('/pages'), {})).data.id
    expect((await a.request('PUT', a.api(`/pages/${mine}/cover`), { fileId: file })).status).toBe(404)
    const other = (await b.request('POST', b.api('/pages'), {})).data.id
    expect((await b.request('PUT', b.api(`/pages/${other}/cover`), { fileId: file })).status).toBe(404)
    const pending = (await b.request('POST', b.api('/files'), { pageId: other, filename: 'a.png', mime: 'image/png', size: 5 })).data.id
    expect((await b.request('PUT', b.api(`/pages/${other}/cover`), { fileId: pending })).status).toBe(404)
    await b.request('DELETE', b.api(`/pages/${other}`))
    await b.request('DELETE', b.api(`/trash/${other}`))
  })

  it('search, members and link previews stay inside the team', async () => {
    expect((await b.request('GET', b.api('/search?q=secr'))).data).toMatchObject([{ kind: 'page', id: page }, { kind: 'row', id: ROW, databaseId: database }])
    expect((await a.request('GET', a.api('/search?q=secret'))).data).toEqual([])
    expect((await a.request('GET', a.api('/members'))).data).toEqual([{ id: a.user.id, name: 'alice' }])
    expect((await a.request('POST', a.api('/unfurl'), { url: 'javascript:alert(1)' })).status).toBe(422)
    expect((await a.request('POST', a.api('/unfurl'), { url: `${baseUrl}/api/health` })).data).toEqual({ preview: null })
  })

  it('an outdated tab gets no collab token', async () => {
    for (const body of [undefined, {}, { schemaVersion: 3 }, { schemaVersion: '4' }]) {
      const { status, data } = await b.request('POST', b.api(`/pages/${page}/collab-token`), body)
      expect([status, data.data.code]).toEqual([409, 'outdated_client'])
    }
  })

  it('only images and videos are ever shown inline', async () => {
    const disposition = async (filename: string, mime: string, query = '') => {
      const content = Buffer.from('<script>alert(1)</script>')
      const { data } = await b.request('POST', b.api('/files'), { pageId: page, filename, mime, size: content.length })
      await fetch(data.uploadUrl, { method: 'PUT', body: content, headers: { 'content-type': mime } })
      await b.request('POST', b.api(`/files/${data.id}/confirm`))
      const location = (await b.request('GET', b.api(`/files/${data.id}${query}`))).headers.get('location')!
      return (await fetch(location)).headers.get('content-disposition')!
    }
    for (const [name, mime] of [['a.html', 'text/html'], ['a.svg', 'image/svg+xml'], ['a.pdf', 'application/pdf'], ['été.txt', 'text/plain']] as const) {
      expect(await disposition(name, mime)).toMatch(/^attachment; filename\*=UTF-8''/)
    }
    expect(await disposition('a.png', 'image/png')).toMatch(/^inline/)
    expect(await disposition('a.mp4', 'video/mp4')).toMatch(/^inline/)
    expect(await disposition('a.png', 'image/png', '?download')).toMatch(/^attachment/)
    const create = async (body: object) => (await b.request('POST', b.api('/files'), { pageId: page, filename: 'a', mime: 'image/png', size: 1, ...body })).status
    expect(await create({ size: 30 * 1024 * 1024 })).toBe(422)
    expect(await create({ size: 30 * 1024 * 1024, mime: 'application/zip' })).toBe(200)
    expect(await create({ size: 201 * 1024 * 1024, mime: 'application/zip' })).toBe(422)
    expect(await create({ mime: 'text/html; charset=x' })).toBe(422)
  })

  it('replacing or removing a cover deletes its file', async () => {
    const own = (await a.request('POST', a.api('/pages'), {})).data.id
    const upload = async () => {
      const { data } = await a.request('POST', a.api('/files'), { pageId: own, filename: 'a.png', mime: 'image/png', size: png.length })
      await fetch(data.uploadUrl, { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } })
      await a.request('POST', a.api(`/files/${data.id}/confirm`))
      return data.id as string
    }
    const [first, second] = [await upload(), await upload()]
    const set = async (fileId: string | null) => (await a.request('PUT', a.api(`/pages/${own}/cover`), { fileId })).data
    expect(await set(first)).toMatchObject({ coverFileId: first, coverPosition: 50 })
    const url = (await a.request('GET', a.api(`/files/${first}`))).headers.get('location')!
    await a.request('PATCH', a.api(`/pages/${own}`), { coverPosition: 80 })
    expect(await set(second)).toMatchObject({ coverFileId: second, coverPosition: 50 })
    expect((await a.request('GET', a.api(`/files/${first}`))).status).toBe(404)
    expect((await fetch(url)).status).toBe(404)
    expect(await set(null)).toMatchObject({ coverFileId: null })
    expect((await a.request('GET', a.api(`/files/${second}`))).status).toBe(404)
    // A page purged with its cover.
    await set(await upload())
    await a.request('DELETE', a.api(`/pages/${own}`))
    expect((await a.request('DELETE', a.api(`/trash/${own}`))).status).toBe(200)
  })

  it('team B still has its data, untouched', async () => {
    const { data } = await b.request('GET', b.api('/pages'))
    expect(data).toMatchObject([{ id: page, title: 'Secret de B' }])
    expect((await b.request('GET', b.api('/trash'))).data).toMatchObject([{ id: trashed }])
  })

  it('a file is served to its team only, from a key under the team prefix', async () => {
    const { status, headers } = await b.request('GET', b.api(`/files/${file}`))
    expect(status).toBe(302)
    const url = new URL(headers.get('location')!)
    expect(url.pathname).toContain(`/teams/${b.team.id}/files/${file}`)
    expect(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(png)).toBe(true)
    // Without its signature the object is private.
    expect((await fetch(url.origin + url.pathname)).status).toBe(403)
  })

  it('the signature fixes the size of an upload', async () => {
    const { data } = await b.request('POST', b.api('/files'), { pageId: page, filename: 'a.png', mime: 'image/png', size: 5 })
    const put = await fetch(data.uploadUrl, { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } })
    expect(put.status).toBe(403)
    expect((await b.request('POST', b.api(`/files/${data.id}/confirm`))).status).toBe(409)
    expect((await b.request('GET', b.api(`/files/${data.id}`))).status).toBe(404)
  })
})

describe('databases', () => {
  let home: string
  let base: string
  const api = (path = '') => a.api(`/databases/${base}${path}`)
  const read = async () => (await a.request('GET', api())).data
  const addRow = async (values: object = {}, extra: object = {}) => (await a.request('POST', api('/rows'), { id: crypto.randomUUID(), values, ...extra })).data.id as string
  const rowIds = async () => (await read()).rows.map((row: { id: string }) => row.id)
  const putField = (id: string, field: object, extra: object = {}) => a.request('PUT', api(`/fields/${id}`), { field, ...extra })
  beforeAll(async () => {
    home = (await a.request('POST', a.api('/pages'), { title: 'Hôte' })).data.id
    base = (await a.request('POST', a.api('/databases'), { ...newDatabase(), pageId: home })).data.id
  })

  it('nothing of another team can be reached through a database of mine', async () => {
    const relation = crypto.randomUUID()
    expect((await putField(relation, { name: 'Page', type: 'relation', rootPageId: page })).status).toBe(404)
    expect((await putField(relation, { name: 'Page', type: 'relation' })).status).toBe(200)
    const row = await addRow()
    expect((await a.request('PATCH', api(`/rows/${row}`), { values: { [relation]: [home] } })).data.values).toEqual({ [relation]: [home] })
    expect((await a.request('PATCH', api(`/rows/${row}`), { values: { [relation]: [home, page] } })).status).toBe(404)
    expect((await a.request('POST', api('/rows'), { id: crypto.randomUUID(), values: { [relation]: [page] } })).status).toBe(404)
    // Ids already used by the other team.
    expect((await a.request('POST', a.api('/databases'), { ...newDatabase(), id: database, pageId: home })).status).toBe(404)
    expect((await a.request('POST', api('/rows'), { id: ROW, values: {} })).status).toBe(404)
    for (const [method, path, body] of [['PATCH', `/rows/${ROW}`, { values: {} }], ['POST', `/rows/${ROW}/move`, { afterId: null }]] as const) expect((await a.request(method, api(path), body)).status).toBe(404)
    await a.request('DELETE', api(`/rows/${ROW}`))
    expect((await b.request('GET', b.api(`/databases/${database}`))).data).toMatchObject({ title: 'Secret de B', rows: [{ id: ROW, values: { [FIELD]: 'Secret de B' } }] })
    expect((await a.request('GET', a.api('/databases'))).data.map((item: { id: string }) => item.id)).toEqual([base])
    await a.request('DELETE', api(`/rows/${row}`))
  })

  it('every request can be sent twice', async () => {
    const id = crypto.randomUUID()
    for (let i = 0; i < 2; i++) expect((await a.request('POST', api('/rows'), { id, values: { [FIELD]: 'x' } })).status).toBe(200)
    expect(await rowIds()).toEqual([id])
    for (let i = 0; i < 2; i++) expect((await a.request('DELETE', api(`/rows/${id}`))).status).toBe(200)
    const input = { ...newDatabase(), pageId: home }
    for (let i = 0; i < 2; i++) expect((await a.request('POST', a.api('/databases'), input)).data.id).toBe(input.id)
    for (let i = 0; i < 2; i++) expect((await a.request('DELETE', a.api(`/databases/${input.id}`))).status).toBe(i ? 404 : 200)
  })

  it('links more than a hundred rows in another database and resolves both directions', async () => {
    const pageId = (await a.request('POST', a.api('/pages'), { title: 'Factures' })).data.id
    const { id: target } = newDatabase()
    const invoices = a.api(`/databases/${target}`)
    const field = crypto.randomUUID()
    const relation = { name: 'Factures', type: 'rowRelation', targetDatabaseId: target }
    const lookupId = crypto.randomUUID()
    const lookup = { name: 'Numéros', type: 'lookup', lookup: { relationFieldId: field, sourceFieldId: FIELD } }
    const ids = Array.from({ length: 154 }, () => crypto.randomUUID())
    const db = createDatabase(inject('databaseUrl'))
    try {
      await db.withTeam(a.team.id, async ({ databases }) => {
        await databases.create({ ...newDatabase(), id: target, pageId, title: 'Factures' })
        for (const [index, id] of ids.entries()) await databases.insertRow(target, { id, values: { [FIELD]: `Facture ${index + 1}` } })
      })
    }
    finally { await db.close() }
    const [first, ...others] = ids
    const source = await addRow({ [FIELD]: 'Entreprise' })
    const set = (values: string[]) => a.request('PATCH', api(`/rows/${source}`), { values: { [field]: values } })
    expect((await putField(field, { ...relation, targetDatabaseId: database })).status).toBe(404)
    expect((await putField(field, { ...relation, targetDatabaseId: base })).status).toBe(422)
    expect((await putField(lookupId, lookup)).status).toBe(422)
    expect((await putField(field, relation)).status).toBe(200)
    expect((await putField(lookupId, lookup)).status).toBe(200)
    expect((await set([first!, source])).status).toBe(404)
    expect((await set([first!, ROW])).status).toBe(404)
    expect((await set(ids)).data.values[field]).toEqual(ids)
    expect((await read()).rows[0].lookups[lookupId]).toEqual(ids.map((_, index) => `Facture ${index + 1}`))
    expect((await a.request('PATCH', api(`/rows/${source}`), { values: { [lookupId]: null } })).status).toBe(422)
    expect((await read()).linkedRows).toEqual(expect.arrayContaining([{ id: first, title: 'Facture 1', databaseId: target }]))
    expect((await a.request('GET', `${invoices}/row-links`)).data).toHaveLength(154)
    const incoming = () => a.request('GET', `${invoices}/rows/${first}/incoming-links`)
    expect((await incoming()).data).toEqual([{ id: source, title: 'Entreprise', databaseId: base, databaseTitle: 'Projets' }])

    await a.request('DELETE', a.api(`/pages/${pageId}`))
    expect((await a.request('GET', `${invoices}/row-links`)).status).toBe(404)
    expect((await read()).rows[0].values[field]).toBeUndefined()
    await a.request('POST', a.api(`/trash/${pageId}/restore`))
    expect((await read()).rows[0].values[field]).toEqual(ids)
    await a.request('DELETE', `${invoices}/rows/${first}`)
    expect((await incoming()).status).toBe(404)
    expect((await read()).rows[0].values[field]).toEqual(others)
    expect((await read()).rows[0].lookups[lookupId]).toHaveLength(153)
    expect((await set(ids)).status).toBe(404)
    expect((await set(others)).status).toBe(200)
    await a.request('DELETE', api(`/rows/${source}`))
    await a.request('DELETE', api(`/fields/${lookupId}`))
    await a.request('DELETE', api(`/fields/${field}`))
    await a.request('DELETE', invoices)
  })

  it('refuses values that do not fit their field', async () => {
    const row = await addRow({ [STATUS]: OPTIONS[0]!.id })
    for (const values of [{ [FIELD]: 3 }, { [STATUS]: 'nope' }, { [STATUS]: [OPTIONS[0]!.id] }]) expect((await a.request('PATCH', api(`/rows/${row}`), { values })).status).toBe(422)
    // Unknown field: removed meanwhile by someone else.
    expect((await a.request('PATCH', api(`/rows/${row}`), { values: { [crypto.randomUUID()]: 'x', [FIELD]: 'ok' } })).data.values).toEqual({ [STATUS]: OPTIONS[0]!.id, [FIELD]: 'ok' })
    expect((await a.request('PATCH', api(`/rows/${row}`), { values: { [STATUS]: null } })).data.values).toEqual({ [FIELD]: 'ok' })
    await a.request('DELETE', api(`/rows/${row}`))
  })

  it('two people edit two cells of a row, and add options, without losing anything', async () => {
    const row = await addRow()
    const notes = crypto.randomUUID()
    await putField(notes, { name: 'Notes', type: 'text' })
    await Promise.all([[FIELD, 'a'], [notes, 'b'], [STATUS, OPTIONS[1]!.id]].map(([id, value]) => a.request('PATCH', api(`/rows/${row}`), { values: { [id!]: value } })))
    expect((await read()).rows[0].values).toEqual({ [FIELD]: 'a', [notes]: 'b', [STATUS]: OPTIONS[1]!.id })
    const added = ['Un', 'Deux'].map(name => ({ id: crypto.randomUUID(), name, color: 'red' }))
    await Promise.all(added.map(option => putField(STATUS, { name: 'Statut', type: 'select', options: [...OPTIONS, option] })))
    const field = (await read()).fields.find((item: { id: string }) => item.id === STATUS)
    expect(field.options.map((option: { name: string }) => option.name).sort()).toEqual(['Deux', 'Terminé', 'Un', 'À faire'].sort())
    // Removed on purpose: gone from the rows too.
    await putField(STATUS, { name: 'Statut', type: 'select', options: OPTIONS.slice(0, 1) }, { removedOptions: [OPTIONS[1]!.id, ...added.map(option => option.id)] })
    expect((await read()).rows[0].values).toEqual({ [FIELD]: 'a', [notes]: 'b' })
    await a.request('DELETE', api(`/fields/${notes}`))
    expect((await read()).rows[0].values).toEqual({ [FIELD]: 'a' })
    await a.request('DELETE', api(`/rows/${row}`))
  })

  it('a change of type keeps what can be read', async () => {
    const field = crypto.randomUUID()
    await putField(field, { name: 'Prix', type: 'text' })
    const [x, y] = [await addRow({ [field]: '1 200,50 €' }), await addRow({ [field]: 'gratuit' })]
    await putField(field, { name: 'Prix', type: 'currency' })
    expect((await read()).rows.map((row: { values: object }) => row.values)).toEqual([{ [field]: 1200.5 }, {}])
    await putField(field, { name: 'Prix', type: 'text' })
    await a.request('PATCH', api(`/rows/${y}`), { values: { [field]: 'cher' } })
    await putField(field, { name: 'Prix', type: 'select', options: [] })
    const { fields, rows } = await read()
    const options = fields.find((item: { id: string }) => item.id === field).options
    expect(options.map((option: { name: string }) => option.name)).toEqual(['1200.5', 'cher'])
    expect(rows.map((row: { values: Record<string, string> }) => row.values[field])).toEqual(options.map((option: { id: string }) => option.id))
    await a.request('DELETE', api(`/fields/${field}`))
    for (const id of [x, y]) await a.request('DELETE', api(`/rows/${id}`))
  })

  it('keeps the title field, at least one view, and clean views', async () => {
    expect((await a.request('DELETE', api(`/fields/${FIELD}`))).data.data.code).toBe('title_field')
    expect((await putField(FIELD, { name: 'Nom', type: 'number' })).status).toBe(422)
    expect((await a.request('DELETE', api(`/views/${VIEW}`))).data.data.code).toBe('last_view')
    const extra = crypto.randomUUID()
    await putField(extra, { name: 'Extra', type: 'number' }, { index: 0 })
    expect((await read()).fields.map((item: { id: string }) => item.id).slice(0, 2)).toEqual([FIELD, extra])
    await a.request('PUT', api(`/views/${VIEW}`), { view: { ...view(VIEW), sorts: [{ fieldId: extra, direction: 'asc' }], hidden: [extra] } })
    await a.request('DELETE', api(`/fields/${extra}`))
    expect((await read()).views[0]).toMatchObject({ sorts: [], hidden: [] })
    for (const bad of [{}, { view: null }, { view: { type: 'board' } }]) expect((await a.request('PUT', api(`/views/${crypto.randomUUID()}`), bad)).status).toBe(422)
  })

  it('orders rows, even after many insertions at the same place', async () => {
    const [x, y] = [await addRow(), await addRow()]
    const middle: string[] = []
    for (let i = 0; i < 60; i++) middle.unshift(await addRow({}, { afterId: x }))
    expect(await rowIds()).toEqual([x, ...middle, y])
    await a.request('POST', api(`/rows/${y}/move`), { afterId: null })
    await a.request('POST', api(`/rows/${x}/move`), { afterId: middle.at(-1) })
    expect(await rowIds()).toEqual([y, ...middle, x])
    for (const id of [x, y, ...middle]) await a.request('DELETE', api(`/rows/${id}`))
  }, 30_000)

  it('follows its page to the trash, read-only, unless another page shows it', async () => {
    const other = (await a.request('POST', a.api('/pages'), { title: 'Autre hôte' })).data.id
    const local = (await a.request('POST', a.api('/databases'), { ...newDatabase(), pageId: other })).data.id
    const at = (path = '') => a.api(`/databases/${local}${path}`)
    await a.request('DELETE', a.api(`/pages/${other}`))
    expect((await a.request('GET', at())).data).toMatchObject({ readOnly: true })
    expect((await a.request('POST', at('/rows'), { id: crypto.randomUUID(), values: {} })).data.data.code).toBe('database_trashed')
    expect((await a.request('GET', a.api('/databases'))).data.map((item: { id: string }) => item.id)).not.toContain(local)
    await a.request('POST', a.api(`/trash/${other}/restore`))
    expect((await a.request('GET', at())).data).toMatchObject({ readOnly: false })
    // Shown by a second page: it survives the first one.
    const heir = (await a.request('POST', a.api('/pages'), { title: 'Héritière', content: { type: 'doc', content: [{ type: 'database', attrs: { databaseId: local } }] } })).data.id
    await a.request('DELETE', a.api(`/pages/${other}`))
    expect((await a.request('GET', at())).data).toMatchObject({ readOnly: false, pageId: heir })
    await a.request('DELETE', a.api(`/trash/${other}`))
    expect((await a.request('GET', at())).status).toBe(200)
    await a.request('DELETE', a.api(`/pages/${heir}`))
    await a.request('DELETE', a.api(`/trash/${heir}`))
    expect((await a.request('GET', at())).status).toBe(404)
  })

  it('file and image fields take uploaded files of the team, and keep them when the page goes', async () => {
    const upload = async (pageId: string, filename: string, mime: string, body: typeof png = png, confirm = true) => {
      const { data } = await a.request('POST', a.api('/files'), { pageId, filename, mime, size: body.length })
      await fetch(data.uploadUrl, { method: 'PUT', body, headers: { 'content-type': mime } })
      if (confirm) await a.request('POST', a.api(`/files/${data.id}/confirm`))
      return data.id as string
    }
    const [attached, picture] = [crypto.randomUUID(), crypto.randomUUID()]
    expect((await putField(attached, { name: 'Pièces', type: 'file' })).status).toBe(200)
    expect((await putField(picture, { name: 'Photos', type: 'image' })).status).toBe(200)
    const image = await upload(home, 'a.png', 'image/png')
    const text = await upload(home, 'notes.txt', 'text/plain', Buffer.from('notes'))
    const pending = await upload(home, 'b.png', 'image/png', png, false)
    const row = await addRow()
    const patch = async (values: object) => a.request('PATCH', api(`/rows/${row}`), { values })
    // A file of the other team, or not uploaded, is unknown; a text is not an image.
    expect((await patch({ [attached]: [file] })).status).toBe(404)
    expect((await patch({ [attached]: [pending] })).status).toBe(404)
    expect((await patch({ [picture]: [text] })).status).toBe(422)
    expect((await patch({ [attached]: Array.from({ length: 21 }, () => crypto.randomUUID()) })).status).toBe(422)
    expect((await patch({ [attached]: [text, image, text], [picture]: [image] })).data.values).toEqual({ [attached]: [text, image], [picture]: [image] })
    expect((await read()).files).toEqual(expect.arrayContaining([
      { id: text, filename: 'notes.txt', mime: 'text/plain', size: 5 },
      { id: image, filename: 'a.png', mime: 'image/png', size: png.length },
    ]))
    expect((await b.request('GET', b.api(`/files/${image}`))).status).toBe(404)
    await a.request('DELETE', api(`/rows/${row}`))

    // Uploaded on a page that is purged: the page that shows the database keeps them.
    const other = (await a.request('POST', a.api('/pages'), { title: 'Première' })).data.id
    const local = (await a.request('POST', a.api('/databases'), { ...newDatabase(), pageId: other })).data.id
    const at = (path = '') => a.api(`/databases/${local}${path}`)
    await a.request('PUT', at(`/fields/${attached}`), { field: { name: 'Pièces', type: 'file' } })
    const kept = await upload(other, 'gardé.png', 'image/png')
    const dropped = await upload(other, 'perdu.png', 'image/png')
    await a.request('POST', at('/rows'), { id: crypto.randomUUID(), values: { [attached]: [kept] } })
    const heir = (await a.request('POST', a.api('/pages'), { title: 'Héritière', content: { type: 'doc', content: [{ type: 'database', attrs: { databaseId: local } }] } })).data.id
    await a.request('DELETE', a.api(`/pages/${other}`))
    expect((await a.request('DELETE', a.api(`/trash/${other}`))).status).toBe(200)
    expect((await a.request('GET', at())).data).toMatchObject({ pageId: heir, files: [{ id: kept }] })
    expect((await a.request('GET', a.api(`/files/${kept}`))).status).toBe(302)
    expect((await a.request('GET', a.api(`/files/${dropped}`))).status).toBe(404)
    await a.request('DELETE', a.api(`/pages/${heir}`))
    await a.request('DELETE', a.api(`/trash/${heir}`))
    expect((await a.request('GET', a.api(`/files/${kept}`))).status).toBe(404)
  })
})

describe('favorites', () => {
  it('lists live pages, oldest star first, and follows the page', async () => {
    const ids: string[] = []
    for (const title of ['un', 'deux']) ids.push((await a.request('POST', a.api('/pages'), { title })).data.id)
    const list = async () => (await a.request('GET', a.api('/favorites'))).data
    expect(await list()).toEqual([])
    for (const id of [ids[1], ids[0], ids[1]]) expect((await a.request('PUT', a.api(`/favorites/${id}`))).status).toBe(200)
    expect(await list()).toEqual([ids[1], ids[0]])
    expect((await b.request('GET', b.api('/favorites'))).data).toEqual([])
    await a.request('DELETE', a.api(`/pages/${ids[1]}`))
    expect(await list()).toEqual([ids[0]])
    expect((await a.request('PUT', a.api(`/favorites/${ids[1]}`))).status).toBe(404)
    await a.request('DELETE', a.api(`/favorites/${ids[0]}`))
    expect(await list()).toEqual([])
    expect((await a.request('DELETE', a.api(`/trash/${ids[1]}`))).status).toBe(200)
  })
})

describe('search', () => {
  const create = async (title: string, text = '') => (await a.request('POST', a.api('/pages'), {
    title, content: { type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] },
  })).data.id as string
  type Hit = { kind: 'page' | 'row' | 'similar', id: string, snippet: string }
  const results = async (client: ApiClient, q: string) => (await client.request('GET', client.api(`/search?q=${encodeURIComponent(q)}`))).data as Hit[]
  /** By words: the pages found by meaning come after, see the next test. */
  const search = async (q: string) => (await results(a, q)).filter(hit => hit.kind !== 'similar')
  const similar = async (client: ApiClient, q: string) => (await results(client, q)).filter(hit => hit.kind === 'similar').map(hit => hit.id)

  it('ignores accents, finds prefixes, ranks titles first, leaves the trash out', async () => {
    const inText = await create('Autre chose', 'Les sauvegardes partent chaque nuit vers le NAS à Zanzibar.')
    const inTitle = await create('Procédure Zanzibar')
    const gone = await create('Zanzibar jetée')
    await a.request('DELETE', a.api(`/pages/${gone}`))
    expect((await search('zanzibar')).map(r => r.id)).toEqual([inTitle, inText])
    expect((await search('procedure')).map(r => r.id)).toContain(inTitle)
    expect((await search('zanzi')).map(r => r.id)).toEqual([inTitle, inText])
    expect((await search('sauvegardes nuit'))[0]).toMatchObject({ id: inText })
    expect((await search('zanzibar'))[1]!.snippet).toContain('\u0001Zanzibar\u0002')
    expect(await search('sauvegardes introuvable')).toEqual([])
    await a.request('DELETE', a.api(`/trash/${gone}`))
  })
  it('finds pages by meaning, inside the team only, and not in the trash', async () => {
    // The test stack embeds word hashes (SEMANTIC_SEARCH=fake): pages sharing words are close.
    const text = 'Contrat chaudière, révision annuelle en octobre.'
    const boiler = await create('Entretien', text)
    const old = await create('Ancienne chaudière', 'Révision de la vieille chaudière.')
    const ofB = (await b.request('POST', b.api('/pages'), { title: 'Entretien', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } })).data.id as string
    // No page has every word: full-text search finds nothing, semantic search finds them.
    const query = 'révision chaudière printemps'
    expect(await search(query)).toEqual([])
    await expect.poll(async () => (await similar(a, query)).sort(), { timeout: 15_000 }).toEqual([boiler, old].sort())
    expect((await results(a, query)).find(hit => hit.id === boiler)?.snippet).toBe(text)
    await expect.poll(() => similar(b, query), { timeout: 15_000 }).toEqual([ofB])
    await a.request('DELETE', a.api(`/pages/${old}`))
    expect(await similar(a, query)).toEqual([boiler])
    // Found by words: listed once, with the word results.
    expect((await results(a, 'chaudière octobre')).map(hit => [hit.kind, hit.id])).toEqual([['page', boiler]])
    await a.request('DELETE', a.api(`/trash/${old}`))
  })
  it('survives any input', async () => {
    for (const q of ['', ' ', '\'', '!!', 'a & | b:*', '%', '_', '\\', '<script>', '()', '\u0000', 'é'.repeat(500)]) {
      expect((await a.request('GET', a.api(`/search?q=${encodeURIComponent(q)}`))).status, q).toBe(200)
    }
  })
})

describe('import', () => {
  const create = (content: unknown) => a.request('POST', a.api('/pages'), { title: 'x', content })
  it('checks the document against the schema', async () => {
    for (const content of [{}, { type: 'paragraph' }, { type: 'doc' }, { type: 'doc', content: [] }, { type: 'doc', content: [{ type: 'script' }] }, { type: 'doc', content: 'x' }, { type: 'doc', content: [{ type: 'text', text: 'x' }] }, { type: 'doc', content: [null] }]) {
      expect((await create(content)).status, JSON.stringify(content)).toBe(422)
    }
    expect((await create({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ok' }] }] })).status).toBe(200)
  })
})

describe('page tree', () => {
  const create = async (title: string, parentId?: string) => (await a.request('POST', a.api('/pages'), { title, parentId })).data.id as string
  const tree = async () => (await a.request('GET', a.api('/pages'))).data as { id: string, parentId: string | null, position: number }[]
  const children = async (parentId: string | null) => (await tree()).filter(p => p.parentId === parentId).map(p => p.id)

  it('reorders and nests pages, refuses cycles', async () => {
    const root = await create('racine')
    const [x, y, z] = [await create('x', root), await create('y', root), await create('z', root)]
    await a.request('POST', a.api(`/pages/${z}/move`), { parentId: root, index: 0 })
    expect(await children(root)).toEqual([z, x, y])
    await a.request('POST', a.api(`/pages/${x}/move`), { parentId: y, index: 0 })
    expect(await children(root)).toEqual([z, y])
    const cycle = await a.request('POST', a.api(`/pages/${root}/move`), { parentId: x, index: 0 })
    expect([cycle.status, cycle.data.data.code]).toEqual([409, 'page_cycle'])
  })

  it('trashes, restores and purges a subtree', async () => {
    const root = await create('racine 2')
    const child = await create('enfant', root)
    const earlier = await create('jetée avant', root)
    await a.request('DELETE', a.api(`/pages/${earlier}`))
    await a.request('DELETE', a.api(`/pages/${root}`))
    expect((await a.request('GET', a.api('/trash'))).data.map((p: { id: string }) => p.id)).toEqual([root, earlier])
    await a.request('POST', a.api(`/trash/${root}/restore`))
    expect(await children(root)).toEqual([child]) // the one trashed earlier stays in the trash
    await a.request('DELETE', a.api(`/pages/${root}`))
    // Restored while its parent is in the trash: back at the root.
    await a.request('POST', a.api(`/trash/${earlier}/restore`))
    expect(await children(null)).toContain(earlier)
    expect((await a.request('DELETE', a.api(`/trash/${root}`))).status).toBe(200)
    expect((await a.request('GET', a.api(`/pages/${child}`))).status).toBe(404)
  })
})

describe('accounts', () => {
  it('rejects a wrong password, a duplicate email and a short password', async () => {
    const client = new ApiClient(baseUrl)
    expect((await client.request('POST', '/api/auth/login', { email: 'nobody@example.test', password: 'x' })).data.data.code).toBe('invalid_credentials')
    const input = { email: `dup-${crypto.randomUUID()}@example.test`, name: 'Dup', password: 'correct horse battery', locale: 'fr', teamName: 'Dup' }
    expect((await client.request('POST', '/api/auth/register', input)).status).toBe(200)
    expect((await client.request('POST', '/api/auth/register', { ...input, email: input.email.toUpperCase() })).data.data.code).toBe('email_taken')
    expect((await client.request('POST', '/api/auth/register', { ...input, email: 'x@example.test', password: 'court' })).status).toBe(422)
  })
})

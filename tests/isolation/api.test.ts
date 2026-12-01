import { globSync } from 'node:fs'
import { beforeAll, describe, expect, inject, it } from 'vitest'
import { ApiClient } from '../support/client.ts'

const baseUrl = inject('baseUrl')
const ROUTES_DIR = new URL('../../apps/web/server/api/t/[team]/', import.meta.url).pathname
let a: ApiClient
let b: ApiClient
let page: string
let trashed: string
let file: string
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

beforeAll(async () => {
  a = await ApiClient.register(baseUrl, 'alice')
  b = await ApiClient.register(baseUrl, 'bob')
  page = (await b.request('POST', b.api('/pages'), { title: 'Secret de B' })).data.id
  trashed = (await b.request('POST', b.api('/pages'), { title: 'Jetée' })).data.id
  await b.request('DELETE', b.api(`/pages/${trashed}`))
  const created = await b.request('POST', b.api('/files'), { pageId: page, filename: 'a.png', mime: 'image/png', size: png.length })
  file = created.data.id
  const put = await fetch(created.data.uploadUrl, { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } })
  expect(put.status).toBe(200)
  expect((await b.request('POST', b.api(`/files/${file}/confirm`))).status).toBe(200)
})

/** One entry per business route. The `covers every route` test fails when one is missing. */
const routes: Record<string, { method: string, path: () => string, body?: () => unknown }> = {
  'activate.post.ts': { method: 'POST', path: () => '/activate' },
  'pages/index.get.ts': { method: 'GET', path: () => '/pages' },
  'pages/index.post.ts': { method: 'POST', path: () => '/pages', body: () => ({ title: 'intrus', parentId: page }) },
  'pages/[id]/index.get.ts': { method: 'GET', path: () => `/pages/${page}` },
  'pages/[id]/index.patch.ts': { method: 'PATCH', path: () => `/pages/${page}`, body: () => ({ title: 'pirate', fullWidth: true }) },
  'pages/[id]/cover.put.ts': { method: 'PUT', path: () => `/pages/${page}/cover`, body: () => ({ fileId: null }) },
  'pages/[id]/index.delete.ts': { method: 'DELETE', path: () => `/pages/${page}` },
  'pages/[id]/move.post.ts': { method: 'POST', path: () => `/pages/${page}/move`, body: () => ({ parentId: null, index: 0 }) },
  'pages/[id]/collab-token.post.ts': { method: 'POST', path: () => `/pages/${page}/collab-token` },
  'trash/index.get.ts': { method: 'GET', path: () => '/trash' },
  'trash/[id]/restore.post.ts': { method: 'POST', path: () => `/trash/${trashed}/restore` },
  'trash/[id]/index.delete.ts': { method: 'DELETE', path: () => `/trash/${trashed}` },
  'files/index.post.ts': { method: 'POST', path: () => '/files', body: () => ({ pageId: page, filename: 'a.png', mime: 'image/png', size: 10 }) },
  'files/[id]/confirm.post.ts': { method: 'POST', path: () => `/files/${file}/confirm` },
  'files/[id]/index.get.ts': { method: 'GET', path: () => `/files/${file}` },
}
const listRoutes = ['pages/index.get.ts', 'trash/index.get.ts', 'activate.post.ts']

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

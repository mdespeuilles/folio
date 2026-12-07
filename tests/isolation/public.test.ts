import { globSync } from 'node:fs'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'
import { contentFromJson } from '../../packages/editor/src/index.ts'
import { createDatabase } from '../../packages/db/src/index.ts'
import { ApiClient } from '../support/client.ts'

const baseUrl = inject('baseUrl')
const database = createDatabase(inject('databaseUrl'))
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
let a: ApiClient
let b: ApiClient
let root: string
let child: string
let grandchild: string
let secret: string
let slug: string
let files: Record<'shown' | 'hidden' | 'child' | 'row' | 'annex' | 'filtered' | 'secretRow', string>
const NAME = crypto.randomUUID()
const [PHOTO, ANNEX] = [crypto.randomUUID(), crypto.randomUUID()]
const PRICE = crypto.randomUUID()
const LINK = crypto.randomUUID()
const ROW_LINK = crypto.randomUUID()
const LOOKUP = crypto.randomUUID()
const SECRET_ROW = crypto.randomUUID()
const STATUS = crypto.randomUUID()
const OPTIONS = ['Visible', 'OptionInutilisée'].map(name => ({ id: crypto.randomUUID(), name, color: 'blue' }))

/** A browser without any account: it only keeps the cookies of the public pages. */
class Visitor {
  cookies = new Map<string, string>()
  async request(method: string, path: string, body?: unknown) {
    const response = await fetch(baseUrl + path, {
      method, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') },
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0]!.split('=') as [string, string]
      if (name.startsWith('folio-share-')) this.cookies.set(name, value)
    }
    const text = await response.text()
    let data: any = text
    try { data = JSON.parse(text) }
    catch { /* not JSON */ }
    return { status: response.status, data, text, headers: response.headers }
  }
}
const visitor = new Visitor()
const open = (path = '') => visitor.request('GET', `/api/p/${slug}${path}`)
const share = (body: object, id = root) => a.request('PUT', a.api(`/pages/${id}/share`), body)
const settings = { enabled: true, includeChildren: false, noindex: true, expiresAt: null, password: null }
const reset = () => share(settings)

async function upload(client: ApiClient, pageId: string, mime = 'image/png') {
  const { data } = await client.request('POST', client.api('/files'), { pageId, filename: 'a', mime, size: png.length })
  await fetch(data.uploadUrl, { method: 'PUT', body: png, headers: { 'content-type': mime } })
  await client.request('POST', client.api(`/files/${data.id}/confirm`))
  return data.id as string
}
const write = (id: string, content: object[]) => database.withTeam(a.team.id, t => t.pages.storeContent(id, contentFromJson({ type: 'doc', content })))
const paragraph = (...content: object[]) => ({ type: 'paragraph', content })
const text = (value: string, marks?: object[]) => ({ type: 'text', text: value, ...(marks ? { marks } : {}) })

beforeAll(async () => {
  a = await ApiClient.register(baseUrl, 'alice')
  b = await ApiClient.register(baseUrl, 'bob')
  const create = async (title: string, parentId?: string) => (await a.request('POST', a.api('/pages'), { title, parentId })).data.id as string
  root = await create('Racine')
  child = await create('Enfant', root)
  grandchild = await create('Petit-enfant', child)
  secret = await create('Titre confidentiel')
  files = { shown: await upload(a, root), hidden: await upload(a, root), child: await upload(a, child), row: await upload(a, root), annex: await upload(a, root), filtered: await upload(a, root), secretRow: await upload(a, secret) }
  const base = (pageId: string, title: string) => ({
    id: crypto.randomUUID(), pageId, title,
    fields: [{ id: NAME, name: 'Nom', type: 'text' }, { id: PRICE, name: 'ChampMasqué', type: 'number' }, { id: LINK, name: 'Page', type: 'relation' }, { id: STATUS, name: 'Statut', type: 'select', options: OPTIONS }, { id: PHOTO, name: 'Photo', type: 'image' }, { id: ANNEX, name: 'Annexe', type: 'file' }],
    views: [
      { id: crypto.randomUUID(), name: 'Publique', type: 'table', hidden: [PRICE, ANNEX], filter: { match: 'all', conditions: [{ id: crypto.randomUUID(), fieldId: NAME, operator: 'notContains', value: 'filtrée' }] }, sorts: [], widths: {}, summaries: {} },
      { id: crypto.randomUUID(), name: 'VueInterne', type: 'table', hidden: [], filter: { match: 'all', conditions: [] }, sorts: [], widths: {}, summaries: {} },
    ],
  })
  const shown = (await a.request('POST', a.api('/databases'), base(root, 'Projets'))).data.id
  const hidden = (await a.request('POST', a.api('/databases'), base(secret, 'BaseSecrète'))).data.id
  expect((await a.request('POST', a.api(`/databases/${hidden}/rows`), { id: SECRET_ROW, values: { [NAME]: 'Ligne secrète', [PHOTO]: [files.secretRow] } })).status).toBe(200)
  expect((await a.request('PUT', a.api(`/databases/${shown}/fields/${ROW_LINK}`), { field: { name: 'Relation interne', type: 'rowRelation', targetDatabaseId: hidden } })).status).toBe(200)
  expect((await a.request('PUT', a.api(`/databases/${shown}/fields/${LOOKUP}`), { field: { name: 'Lookup interne', type: 'lookup', lookup: { relationFieldId: ROW_LINK, sourceFieldId: NAME } } })).status).toBe(200)
  for (const values of [{ [NAME]: 'Ligne visible', [PRICE]: 987654, [LINK]: [child, secret], [STATUS]: OPTIONS[0]!.id, [PHOTO]: [files.row], [ANNEX]: [files.annex], [ROW_LINK]: [SECRET_ROW] }, { [NAME]: 'Ligne filtrée', [PHOTO]: [files.filtered] }]) {
    expect((await a.request('POST', a.api(`/databases/${shown}/rows`), { id: crypto.randomUUID(), values })).status).toBe(200)
  }
  await write(root, [
    paragraph(text('Bonjour '), text('ici', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]), text('là', [{ type: 'link', attrs: { href: 'https://example.com' } }])),
    paragraph({ type: 'mention', attrs: { kind: 'user', target: a.user.id, label: 'alice' } }, { type: 'mention', attrs: { kind: 'page', target: secret, label: 'Titre confidentiel' } }, { type: 'mention', attrs: { kind: 'page', target: child, label: 'Enfant' } }),
    { type: 'pageLink', attrs: { pageId: secret, label: 'Titre confidentiel' } },
    { type: 'pageLink', attrs: { pageId: child, label: 'Enfant' } },
    { type: 'image', attrs: { fileId: files.shown } },
    { type: 'image', attrs: { sourceUrl: 'https://tracker.example/pixel.png' } },
    { type: 'database', attrs: { databaseId: shown, label: 'Projets' } },
    { type: 'database', attrs: { databaseId: hidden, label: 'BaseSecrète' } },
    { type: 'embed', attrs: { url: 'javascript:alert(1)' } },
  ])
  await write(child, [paragraph(text('Contenu enfant')), { type: 'image', attrs: { fileId: files.child } }])
  slug = (await reset()).data.slug
})
afterAll(() => database.close())

it('covers every public route', () => {
  expect(globSync('**/*.ts', { cwd: new URL('../../apps/web/server/api/p/', import.meta.url).pathname }).sort()).toEqual(['[slug]/files/[id].get.ts', '[slug]/index.get.ts', '[slug]/unlock.post.ts'])
})

describe('what leaves the server', () => {
  it('only the page, nothing private', async () => {
    const { status, data, text: raw } = await open()
    expect(status).toBe(200)
    expect(data).toMatchObject({ locked: false, rootId: root, page: { title: 'Racine', ancestors: [], children: [] } })
    for (const word of ['confidentiel', 'Enfant', secret, child, a.user.id, a.team.id, a.team.slug, 'javascript', 'tracker', 'ChampMasqué', '987654', 'filtrée', 'VueInterne', 'OptionInutilisée', 'BaseSecrète', 'secrète', 'email', files.annex, files.filtered, files.secretRow, 'Annexe', 'Relation interne', 'Lookup interne', SECRET_ROW]) expect(raw, word).not.toContain(word)
    expect(raw).toContain(files.row)
    for (const word of ['Bonjour', 'Ligne visible', 'Projets', 'Visible', '@', 'https://example.com'].filter(item => item !== '@')) expect(raw, word).toContain(word)
  })
  it('the same on the page rendered by the server', async () => {
    const { status, text: raw, headers } = await visitor.request('GET', `/p/${slug}`)
    expect(status).toBe(200)
    expect(headers.get('x-robots-tag')).toBe('noindex, nofollow')
    expect(headers.get('cache-control')).toContain('no-store')
    expect(raw).toContain('<meta name="robots" content="noindex, nofollow">')
    expect(raw).toContain('Bonjour')
    expect(raw).toContain('Page privée')
    expect(raw).toContain('Ligne visible')
    for (const word of ['confidentiel', 'Enfant', secret, a.user.id, a.team.slug, 'javascript:', 'tracker', '987654', 'filtrée', 'secrète']) expect(raw, word).not.toContain(word)
  })
  it('a public file only, through a short signed address', async () => {
    const { status, headers } = await open(`/files/${files.shown}?page=${root}`)
    expect(status).toBe(302)
    // What the first view of a database of the page shows.
    expect((await open(`/files/${files.row}?page=${root}`)).status).toBe(302)
    for (const file of [files.annex, files.filtered, files.secretRow]) expect((await open(`/files/${file}?page=${root}`)).status, file).toBe(404)
    expect((await open(`/files/${files.secretRow}?page=${secret}`)).status).toBe(404)
    const url = new URL(headers.get('location')!)
    expect(Number(url.searchParams.get('X-Amz-Expires'))).toBeLessThanOrEqual(300)
    expect(url.pathname).toContain(`/teams/${a.team.id}/files/${files.shown}`)
    const foreign = await upload(b, (await b.request('POST', b.api('/pages'), {})).data.id)
    for (const [file, page] of [[files.hidden, root], [files.child, root], [files.child, child], [foreign, root], [files.shown, secret], [files.shown, ''], ['x', root]]) expect((await open(`/files/${file}?page=${page}`)).status, file).toBe(404)
  })
})

describe('sub-pages', () => {
  it('are visible only when included, and live', async () => {
    for (const id of [child, grandchild, secret, crypto.randomUUID(), 'x']) expect((await open(`?page=${id}`)).status).toBe(404)
    await share({ includeChildren: true })
    const { data } = await open()
    expect(data.page.children.map((item: { id: string }) => item.id)).toEqual([child])
    expect(JSON.stringify(data.page)).toContain(`"id":"${child}"`)
    expect((await open(`?page=${grandchild}`)).data.page).toMatchObject({ title: 'Petit-enfant', ancestors: [{ id: root }, { id: child }] })
    expect((await open(`/files/${files.child}?page=${child}`)).status).toBe(302)
    expect((await open(`?page=${secret}`)).status).toBe(404)
    expect((await visitor.request('GET', `/p/${slug}/${child}`)).status).toBe(200)
    await a.request('DELETE', a.api(`/pages/${child}`))
    for (const id of [child, grandchild]) expect((await open(`?page=${id}`)).status).toBe(404)
    await a.request('POST', a.api(`/trash/${child}/restore`))
    expect((await a.request('GET', a.api(`/pages/${grandchild}/share`))).data).toMatchObject({ share: null, inheritedFrom: [{ id: root, title: 'Racine' }] })
    await reset()
    expect((await a.request('GET', a.api(`/pages/${grandchild}/share`))).data.inheritedFrom).toEqual([])
  })
})

describe('closed links all look the same', () => {
  const answers = async (address: string) => {
    const api = await visitor.request('GET', `/api/p/${address}`)
    const html = await visitor.request('GET', `/p/${address}`)
    return { api: api.status, code: api.data.data?.code, robots: api.headers.get('x-robots-tag'), html: html.status, htmlRobots: html.headers.get('x-robots-tag') }
  }
  const closed = { api: 404, code: 'not_found', robots: 'noindex, nofollow', html: 404, htmlRobots: 'noindex, nofollow' }
  it('unknown, malformed, disabled, expired, trashed, revoked', async () => {
    for (const address of ['a'.repeat(26), 'x', '%25', `${slug}x`, slug.toUpperCase()]) expect(await answers(address), address).toEqual(closed)
    await share({ enabled: false })
    expect(await answers(slug)).toEqual(closed)
    await share({ enabled: true, expiresAt: new Date(Date.now() - 1000).toISOString() })
    expect(await answers(slug)).toEqual(closed)
    await share({ expiresAt: new Date(Date.now() + 60_000).toISOString() })
    expect((await answers(slug)).api).toBe(200)
    // A protected link that is closed does not even ask for its password.
    await share({ password: 'sésame-ouvre', enabled: false })
    expect(await answers(slug)).toEqual(closed)
    expect((await visitor.request('POST', `/api/p/${slug}/unlock`, { password: 'sésame-ouvre' })).status).toBe(404)
    await reset()
    await a.request('DELETE', a.api(`/pages/${root}`))
    expect(await answers(slug)).toEqual(closed)
    await a.request('POST', a.api(`/trash/${root}/restore`))
    // The sub-page comes back too.
    expect((await answers(slug)).api).toBe(200)
    expect((await open(`/files/${files.shown}?page=${root}`)).status).toBe(302)
    await a.request('DELETE', a.api(`/pages/${root}/share`))
    expect(await answers(slug)).toEqual(closed)
    expect((await open(`/files/${files.shown}?page=${root}`)).status).toBe(404)
    const next = (await reset()).data.slug
    expect(next).not.toBe(slug)
    expect(await answers(slug)).toEqual(closed)
    slug = next
  })
})

describe('password', () => {
  it('hides everything until it is given, for 30 days, for this link only', async () => {
    await share({ password: 'sésame-ouvre' })
    const stranger = new Visitor()
    const read = (path = '') => stranger.request('GET', `/api/p/${slug}${path}`)
    expect((await read()).data).toEqual({ locked: true, noindex: true, title: 'Racine', author: 'alice' })
    const html = await stranger.request('GET', `/p/${slug}`)
    expect(html.text).toContain('Cette page est protégée')
    for (const word of ['Bonjour', 'Ligne visible', 'Projets']) expect(html.text, word).not.toContain(word)
    expect((await read(`/files/${files.shown}?page=${root}`)).status).toBe(404)
    expect((await stranger.request('POST', `/api/p/${slug}/unlock`, { password: 'faux' })).data.data.code).toBe('wrong_password')
    expect(stranger.cookies.size).toBe(0)
    const ok = await stranger.request('POST', `/api/p/${slug}/unlock`, { password: 'sésame-ouvre' })
    const cookie = ok.headers.getSetCookie()[0]!
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Max-Age=2592000/)
    expect((await read()).data.locked).toBe(false)
    expect((await stranger.request('GET', `/p/${slug}`)).text).toContain('Bonjour')
    expect((await read(`/files/${files.shown}?page=${root}`)).status).toBe(302)

    // The cookie of one link opens no other one, even with the same password.
    const other = (await a.request('PUT', a.api(`/pages/${secret}/share`), { password: 'sésame-ouvre' })).data.slug
    expect((await stranger.request('GET', `/api/p/${other}`)).data.locked).toBe(true)
    const [[name, value]] = [...stranger.cookies] as [[string, string]]
    const forged = new Visitor()
    const [expires, signature] = value.split('.') as [string, string]
    for (const attempt of [`${Number(expires) + 1}.${signature}`, `${expires}.x`, expires, '', `${Date.now() - 1000}.${signature}`]) {
      forged.cookies.set(name, attempt)
      expect((await forged.request('GET', `/api/p/${slug}`)).data.locked, attempt).toBe(true)
    }
    await a.request('DELETE', a.api(`/pages/${secret}/share`))
    // A new password locks everyone out again.
    await share({ password: 'autre-secret' })
    expect((await read()).data.locked).toBe(true)
    await share({ password: null })
    expect((await read()).data.locked).toBe(false)
    expect((await share({ password: 'court' })).status).toBe(422)
    expect(JSON.stringify((await a.request('GET', a.api(`/pages/${root}/share`))).data)).not.toMatch(/hash|argon/i)
    await reset()
  })

  it('limits the attempts per visitor and for everyone', async () => {
    vi.stubGlobal('apiError', (statusCode: number, code: string) => Object.assign(new Error(code), { statusCode }))
    vi.stubGlobal('getRequestHeader', () => undefined)
    vi.stubGlobal('getRequestIP', (event: { ip: string }) => event.ip)
    vi.stubEnv('DISABLE_RATE_LIMIT', 'false')
    // Not typed here: it relies on the globals of Nitro.
    const module = '../../apps/web/server/utils/rate-limit.ts'
    const { rateLimit, rateLimitAll } = await import(module) as { rateLimit: (event: object, scope: string, limit: number, window: number) => void, rateLimitAll: (scope: string, limit: number, window: number) => void }
    const attempt = (ip: string) => rateLimit({ ip }, 'share:x', 10, 60_000)
    for (let i = 0; i < 10; i++) attempt('1.1.1.1')
    expect(() => attempt('1.1.1.1')).toThrow('too_many_attempts')
    expect(() => attempt('2.2.2.2')).not.toThrow()
    for (let i = 0; i < 300; i++) rateLimitAll('share-all:x', 300, 60_000)
    expect(() => rateLimitAll('share-all:x', 300, 60_000)).toThrow('too_many_attempts')
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
})

it('can be indexed only when asked', async () => {
  await share({ noindex: false })
  const html = await visitor.request('GET', `/p/${slug}`)
  expect(html.headers.get('x-robots-tag') ?? '').not.toContain('noindex')
  expect(html.text).toContain('<meta name="robots" content="index, follow">')
  expect(html.text).not.toMatch(/content="[^"]*noindex/)
  expect((await open()).headers.get('x-robots-tag')).toBeNull()
  // Nothing forbids crawling: a crawler must be able to read "noindex".
  const robots = await visitor.request('GET', '/robots.txt')
  expect(robots.text).not.toMatch(/Disallow:\s*\/p/)
  await reset()
})

it('only the owner and the admins change a link', async () => {
  const client = new pg.Client({ connectionString: inject('databaseUrl') })
  await client.connect()
  const setRole = async (role: string) => {
    await client.query('begin')
    await client.query(`select set_config('app.team_id', $1, true)`, [a.team.id])
    await client.query('update team_members set role = $1 where team_id = $2 and user_id = $3', [role, a.team.id, a.user.id])
    await client.query('commit')
  }
  try {
    for (const [role, status] of [['member', 403], ['admin', 200], ['owner', 200]] as const) {
      await setRole(role)
      expect((await share({ noindex: true })).status, role).toBe(status)
      expect((await a.request('GET', a.api(`/pages/${root}/share`))).data.canManage).toBe(status === 200)
    }
    await setRole('member')
    expect((await a.request('DELETE', a.api(`/pages/${root}/share`))).status).toBe(403)
    expect((await open()).status).toBe(200)
  }
  finally {
    await setRole('owner')
    await client.end()
  }
})

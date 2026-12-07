import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import * as Y from 'yjs'
import { collabDocumentName, signCollabToken } from '../../packages/db/src/collab-token.ts'
import { createDatabase } from '../../packages/db/src/index.ts'
import { ApiClient } from '../support/client.ts'
import { twoColorPng } from '../support/png.ts'

const baseUrl = inject('baseUrl')
const database = createDatabase(inject('databaseUrl'))
const cleanups: (() => unknown)[] = []
let a: ApiClient
let b: ApiClient
let tokenA: string
let readToken: string
let clientA: Client
let pageB: string
let baseB: string
let rowB: string
let blockB: string
let baseA: string
let homeA: string
let fileB: string
let pendingB: string
const png = twoColorPng(4, 2)
const F = Object.fromEntries(['name', 'status', 'budget', 'due', 'client', 'tags', 'done'].map(key => [key, crypto.randomUUID()])) as Record<'name' | 'status' | 'budget' | 'due' | 'client' | 'tags' | 'done', string>
const option = (name: string) => ({ id: crypto.randomUUID(), name, color: 'blue' })
const newBase = (pageId: string, title: string) => ({
  id: crypto.randomUUID(), pageId, title,
  fields: [
    { id: F.name, name: 'Nom', type: 'text' }, { id: F.status, name: 'Statut', type: 'select', options: [option('À faire'), option('Terminé')] }, { id: F.budget, name: 'Budget', type: 'currency', currency: 'EUR' },
    { id: F.due, name: 'Échéance', type: 'date' }, { id: F.client, name: 'Client', type: 'relation' }, { id: F.tags, name: 'Tags', type: 'multiSelect', options: [] }, { id: F.done, name: 'Fait', type: 'checkbox' },
  ],
  views: [{ id: crypto.randomUUID(), name: 'Tableau', type: 'table', filter: { match: 'all', conditions: [] }, sorts: [], hidden: [], widths: {}, summaries: {} }],
})

async function connect(token: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }))
  cleanups.push(() => client.close())
  return client
}
async function call(client: Client, name: string, args: object = {}): Promise<{ error: boolean, text: string, data: any }> {
  const result = await client.callTool({ name, arguments: args as Record<string, unknown> }) as { isError?: boolean, content: { text: string }[] }
  const text = result.content[0]!.text
  let data: unknown
  try { data = JSON.parse(text) }
  catch { /* an error message */ }
  return { error: result.isError === true, text, data }
}
const ok = async (name: string, args: object = {}) => {
  const result = await call(clientA, name, args)
  expect(result.error, result.text).toBe(false)
  return result.data
}
const newToken = async (client: ApiClient, write: boolean) => (await client.request('POST', client.api('/tokens'), { name: 'Test', write })).data.token as string
const markdownOf = async (id: string) => ((await ok('get_page', { page_id: id })).markdown as string).replace(/<!-- id: [^>]* -->\n/g, '').trim()

beforeAll(async () => {
  a = await ApiClient.register(baseUrl, 'alice')
  b = await ApiClient.register(baseUrl, 'bob')
  tokenA = await newToken(a, true)
  readToken = await newToken(a, false)
  clientA = await connect(tokenA)
  const clientB = await connect(await newToken(b, true))
  pageB = (await call(clientB, 'create_page', { title: 'Secret de B', markdown: 'Contenu secret' })).data.id
  blockB = (await call(clientB, 'get_page', { page_id: pageB, nested_ids: true })).data.blocks[0].id
  const made = newBase(pageB, 'Base secrète')
  baseB = (await b.request('POST', b.api('/databases'), made)).data.id
  rowB = crypto.randomUUID()
  await b.request('POST', b.api(`/databases/${baseB}/rows`), { id: rowB, values: { [F.name]: 'Ligne secrète' } })
  fileB = (await call(clientB, 'add_file', { page_id: pageB, data: png.toString('base64'), filename: 'secret.png' })).data.file_id
  pendingB = (await call(clientB, 'create_upload', { page_id: pageB, filename: 'secret.pdf', mime: 'application/pdf', size: 3 })).data.file_id
  homeA = (await a.request('POST', a.api('/pages'), { title: 'Hôte' })).data.id
  baseA = (await a.request('POST', a.api('/databases'), newBase(homeA, 'Projets'))).data.id
})
afterAll(async () => {
  for (const cleanup of cleanups) await cleanup()
  await database.close()
})

const READ_TOOLS = ['get_file', 'get_page', 'list_databases', 'list_files', 'query_database', 'search_pages']
const WRITE_TOOLS = ['add_file', 'create_database', 'create_page', 'create_upload', 'delete_block', 'insert_blocks', 'update_block', 'update_database', 'update_page', 'upsert_rows']

describe('access', () => {
  const post = (headers: Record<string, string>, body: unknown = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) => fetch(`${baseUrl}/mcp`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', ...headers },
  })
  it('needs a valid token, and nothing but a token', async () => {
    for (const authorization of ['', 'Bearer', 'Bearer x', `Bearer folio_${'a'.repeat(43)}`, `Basic ${tokenA}`, `Bearer ${tokenA}x`, 'Bearer %', `Bearer ${tokenA.toLowerCase()}`]) {
      const response = await post(authorization ? { authorization } : {})
      expect(response.status, authorization).toBe(401)
      expect(response.headers.get('www-authenticate')).toMatch(/^Bearer/)
    }
    // A session cookie is not enough.
    const session = await a.request('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(session.status).toBe(401)
    expect((await post({ authorization: `Bearer ${tokenA}` })).status).toBe(200)
    for (const method of ['GET', 'DELETE']) expect((await fetch(`${baseUrl}/mcp`, { method, headers: { authorization: `Bearer ${tokenA}` } })).status).toBe(405)
    for (const body of ['nope', {}, null]) expect((await post({ authorization: `Bearer ${tokenA}` }, body)).status).toBe(400)
  })
  it('lists every tool; a read token has no write tool', async () => {
    const names = async (client: Client) => (await client.listTools()).tools.map(tool => tool.name).sort()
    expect(await names(clientA)).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort())
    const reader = await connect(readToken)
    expect(await names(reader)).toEqual(READ_TOOLS)
    for (const name of WRITE_TOOLS) expect((await call(reader, name, { title: 'x' })).error, name).toBe(true)
  })
  it('ends with the token, the membership, or the role', async () => {
    const token = await newToken(a, true)
    const status = async () => (await post({ authorization: `Bearer ${token}` })).status
    expect(await status()).toBe(200)
    const listed = (await a.request('GET', a.api('/tokens'))).data
    expect(JSON.stringify(listed)).not.toContain(token)
    expect(listed[0]).toMatchObject({ name: 'Test', hint: token.slice(0, 10), scopes: ['read', 'write'], owner: 'alice' })
    expect(listed[0].lastUsedAt).not.toBeNull()
    expect((await a.request('DELETE', a.api(`/tokens/${listed[0].id}`))).status).toBe(200)
    expect(await status()).toBe(401)
    expect((await a.request('DELETE', a.api(`/tokens/${listed[0].id}`))).status).toBe(404)

    const client = new pg.Client({ connectionString: inject('databaseUrl') })
    await client.connect()
    const asTeam = async (query: string, params: unknown[]) => {
      await client.query('begin')
      await client.query(`select set_config('app.team_id', $1, true)`, [a.team.id])
      await client.query(query, params)
      await client.query('commit')
    }
    const role = (value: string) => asTeam('update team_members set role = $1 where team_id = $2 and user_id = $3', [value, a.team.id, a.user.id])
    try {
      await role('guest')
      expect((await post({ authorization: `Bearer ${tokenA}` })).status).toBe(401)
      await role('member')
      expect((await post({ authorization: `Bearer ${tokenA}` })).status).toBe(200)
      for (const [method, path, body] of [['GET', '/tokens', undefined], ['POST', '/tokens', { name: 'x', write: true }], ['DELETE', `/tokens/${crypto.randomUUID()}`, undefined]] as const) expect((await a.request(method, a.api(path), body)).status).toBe(403)
    }
    finally {
      await role('owner')
      await client.end()
    }
  })
  it('the database only shows the token presented', async () => {
    const client = new pg.Client({ connectionString: inject('databaseUrl') })
    await client.connect()
    try {
      await client.query('begin')
      await client.query(`select set_config('app.team_id', '', true), set_config('app.token_hash', 'x', true)`)
      expect((await client.query('select 1 from api_tokens')).rowCount).toBe(0)
      await client.query('rollback')
    }
    finally { await client.end() }
    expect(await database.apiToken(tokenA)).toMatchObject({ teamId: a.team.id, userId: a.user.id, scopes: ['read', 'write'] })
    expect(await database.apiToken('folio_x')).toBeNull()
  })
})

describe('isolation: a token of team A and the data of team B', () => {
  const attempts = (): Record<string, object> => ({
    search_pages: { query: 'secret' },
    get_page: { page_id: pageB },
    create_page: { title: 'intruse', parent_id: pageB },
    update_page: { page_id: pageB, markdown: 'pirate', title: 'pirate' },
    update_block: { page_id: pageB, block_id: blockB, markdown: 'pirate' },
    insert_blocks: { page_id: pageB, markdown: 'pirate' },
    delete_block: { page_id: pageB, block_id: blockB },
    list_databases: {},
    query_database: { database_id: baseB },
    upsert_rows: { database_id: baseB, rows: [{ id: rowB, values: { Nom: 'pirate' } }] },
    create_database: { page_id: pageB, title: 'pirate', fields: [{ name: 'Nom', type: 'text' }] },
    list_files: { page_id: pageB },
    get_file: { file_id: fileB },
    create_upload: { page_id: pageB, filename: 'x.png', mime: 'image/png', size: 5 },
    add_file: { page_id: pageB, data: png.toString('base64'), filename: 'x.png' },
    update_database: { database_id: baseB, title: 'pirate', add_fields: [{ name: 'pirate', type: 'text' }], update_fields: [{ field: 'Statut', name: 'pirate' }] },
  })
  it('covers every tool', async () => {
    expect(Object.keys(attempts()).sort()).toEqual((await clientA.listTools()).tools.map(tool => tool.name).sort())
  })
  it('nothing is read, listed or changed', async () => {
    // Team B's pages have their passages: semantic search had something to leak.
    await expect.poll(() => database.teamsWithStaleChunks('fake'), { timeout: 15_000 }).not.toContain(b.team.id)
    for (const [name, args] of Object.entries(attempts())) {
      const result = await call(clientA, name, args)
      expect(result.text, name).not.toMatch(/secr[eè]te?|Contenu secret/)
      for (const id of [pageB, baseB, rowB, fileB, b.team.id]) expect(result.text.replaceAll(JSON.stringify(args), ''), name).not.toContain(id)
      if (name === 'search_pages') expect(result.data).toEqual({ pages: [], rows: [], similar: [] })
      else if (name === 'list_databases') expect(result.data.databases.map((item: { id: string }) => item.id)).toEqual([baseA])
      else expect([result.error, result.text], name).toEqual([true, 'Not found.'])
    }
    // Through my own objects.
    for (const [name, args] of [
      ['upsert_rows', { database_id: baseA, rows: [{ values: { Nom: 'x', Client: pageB } }] }],
      ['upsert_rows', { database_id: baseA, rows: [{ values: { Nom: 'x', Client: 'Secret de B' } }] }],
      ['upsert_rows', { database_id: baseA, rows: [{ id: rowB, values: { Nom: 'x' } }] }],
      ['update_block', { page_id: homeA, block_id: blockB, markdown: 'x' }],
      ['create_database', { page_id: homeA, title: 'x', after_block_id: blockB, fields: [{ name: 'Nom', type: 'text' }] }],
      ['add_file', { page_id: homeA, file_id: fileB }],
      ['add_file', { page_id: homeA, file_id: pendingB }],
      ['get_file', { file_id: pendingB }],
      ['update_database', { database_id: baseA, update_fields: [{ field: 'Client', type: 'text', add_options: ['x'] }] }],
    ] as const) expect((await call(clientA, name, args)).error, JSON.stringify(args)).toBe(true)
    expect((await ok('query_database', { database_id: baseA })).total).toBe(0)
    expect((await b.request('GET', b.api(`/pages/${pageB}`))).data.title).toBe('Secret de B')
    expect((await ok('list_databases')).databases.map((item: { id: string }) => item.id)).toEqual([baseA])
    const secret = (await b.request('GET', b.api('/databases'))).data
    expect(secret.map((item: { id: string, title: string }) => [item.id, item.title])).toEqual([[baseB, 'Base secrète']])
    const { fields } = (await b.request('GET', b.api(`/databases/${baseB}`))).data
    expect(fields.map((field: { name: string }) => field.name)).toEqual(['Nom', 'Statut', 'Budget', 'Échéance', 'Client', 'Tags', 'Fait'])
    expect((await b.request('GET', b.api(`/databases/${baseB}`))).data.rows).toMatchObject([{ id: rowB, values: { [F.name]: 'Ligne secrète' } }])
    const content = await database.withTeam(b.team.id, t => t.pages.contentJson(pageB))
    expect(JSON.stringify(content)).toContain('Contenu secret')
  })
  it('a trashed page looks like an unknown one', async () => {
    const { id } = await ok('create_page', { title: 'Jetée', markdown: 'x' })
    await a.request('DELETE', a.api(`/pages/${id}`))
    for (const [name, args] of [['get_page', { page_id: id }], ['update_page', { page_id: id, markdown: 'x' }], ['insert_blocks', { page_id: id, markdown: 'x' }], ['create_page', { title: 'x', parent_id: id }], ['create_database', { page_id: id, title: 'x', fields: [{ name: 'Nom', type: 'text' }] }]] as const) expect(await call(clientA, name, args)).toMatchObject({ error: true, text: 'Not found.' })
  })
})

describe('pages', () => {
  it('create, read, search, rewrite', async () => {
    const source = '# Guide\n\nUn **mot**.\n\n- [x] fait\n- [ ] à faire\n\n> [!TIP]\n> Astuce\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'
    const { id, url } = await ok('create_page', { title: 'Guide', markdown: source, icon: 'rocket' })
    expect(url).toBe(`${baseUrl}/t/${a.team.slug}/p/${id}`)
    const page = await ok('get_page', { page_id: id })
    expect(page).toMatchObject({ title: 'Guide', icon: 'rocket', parent: null, children: [] })
    const text = await markdownOf(id)
    for (const part of ['Un **mot**.', '- [x] fait', '> [!TIP]\n> Astuce']) expect(text).toContain(part)
    expect(text).not.toContain('# Guide')
    const child = await ok('create_page', { title: 'Zébulon', parent_id: id })
    expect((await ok('get_page', { page_id: id })).children).toEqual([{ id: child.id, title: 'Zébulon' }])
    expect((await ok('search_pages', { query: 'zebul' })).pages).toMatchObject([{ id: child.id, path: ['Guide'] }])
    expect((await ok('search_pages')).pages.length).toBeGreaterThan(1)
    // By meaning (word hashes on the test stack): no page has both words, the guide shares one.
    await expect.poll(async () => (await ok('search_pages', { query: 'astuce introuvable' })).similar.map((hit: { id: string }) => hit.id), { timeout: 15_000 }).toContain(id)
    expect((await ok('search_pages', { query: 'astuce introuvable' })).similar.find((hit: { id: string }) => hit.id === id)).toMatchObject({ title: 'Guide', path: [], passage: expect.stringContaining('Astuce'), score: expect.any(Number) })
    const ids = [...page.markdown.matchAll(/<!-- id: ([0-9a-f-]{36}) -->/g)].map(match => match[1])
    await ok('update_page', { page_id: id, markdown: page.markdown.replace('Un **mot**.', 'Autre chose.'), title: 'Guide 2' })
    const after = await ok('get_page', { page_id: id })
    expect(after.title).toBe('Guide 2')
    expect([...after.markdown.matchAll(/<!-- id: ([0-9a-f-]{36}) -->/g)].map((match: string[]) => match[1])).toEqual(ids)
    expect(await markdownOf(id)).toContain('Autre chose.')
    expect((await call(clientA, 'update_page', { page_id: id })).error).toBe(true)
  })

  it('blocks: replace, insert, delete', async () => {
    const { id } = await ok('create_page', { title: 'Blocs', markdown: 'un\n\ndeux\n\n- a\n- b' })
    const blocks = async () => (await ok('get_page', { page_id: id, nested_ids: true })).blocks as { id: string, type: string, text: string }[]
    const find = async (text: string, type = 'paragraph') => (await blocks()).find(block => block.text === text && block.type === type)!.id
    const second = await find('deux')
    await ok('update_block', { page_id: id, block_id: second, markdown: '## Deux' })
    expect(await find('Deux', 'heading')).toBe(second)
    const { block_ids: added } = await ok('insert_blocks', { page_id: id, after_block_id: second, markdown: 'trois\n\nquatre' })
    expect(added).toHaveLength(2)
    await ok('insert_blocks', { page_id: id, position: 'start', markdown: 'zéro' })
    await ok('insert_blocks', { page_id: id, after_block_id: await find('a', 'listItem'), markdown: 'milieu' })
    await ok('delete_block', { page_id: id, block_id: added[1] })
    expect(await markdownOf(id)).toBe('zéro\n\nun\n\n## Deux\n\ntrois\n\n- a\n- milieu\n- b')
    const refused = await call(clientA, 'delete_block', { page_id: id, block_id: added[1] })
    expect(refused).toMatchObject({ error: true })
    expect(refused.text).toContain('No block')
    expect((await call(clientA, 'insert_blocks', { page_id: id, markdown: 'x', position: 'end', after_block_id: second })).error).toBe(true)
    const broken = '<!-- columns -->\n\n<!-- column -->\n\na'
    for (const [name, args] of [['insert_blocks', { page_id: id }], ['update_block', { page_id: id, block_id: second }], ['update_page', { page_id: id }], ['create_page', { title: 'Colonnes' }], ['create_page', { title: 'a' }]] as const) expect(await call(clientA, name, { ...args, markdown: broken })).toMatchObject({ error: true, text: expect.stringContaining('<!-- /columns -->') })
    await ok('insert_blocks', { page_id: id, markdown: `${broken}\n\n<!-- column 2 -->\n\n**\`b\`**\n\n<!-- /columns -->` })
    expect((await ok('get_page', { page_id: id })).markdown).toContain('<!-- column 2 -->\n\n`b`')
  })

  it('never lets unsafe content in', async () => {
    const { id } = await ok('create_page', { title: 'Piège', markdown: '[x](javascript:alert(1)) <script>alert(1)</script>\n\n[y](javascript:alert(1) "folio:bookmark")' })
    const content = JSON.stringify(await database.withTeam(a.team.id, t => t.pages.contentJson(id)))
    expect(content).not.toMatch(/"href":"javascript|"url":"javascript|"type":"script/)
    for (const args of [{ title: 'x', markdown: 'a'.repeat(500_001) }, { title: 'x', parent_id: 'nope' }, {}]) expect((await call(clientA, 'create_page', args)).error).toBe(true)
  })

  it('reaches open tabs at once, keeps what they type, and reads it back', async () => {
    const { id } = await ok('create_page', { title: 'Ouverte', markdown: 'un\n\ndeux' })
    const socket = new HocuspocusProviderWebsocket({ url: inject('collabUrl') })
    const tab = new Y.Doc()
    const messages: string[] = []
    const ready = new Promise<void>((resolve) => {
      const provider = new HocuspocusProvider({
        websocketProvider: socket, document: tab, name: collabDocumentName(a.team.id, id), onSynced: () => resolve(), onStateless: ({ payload }) => { messages.push(payload) },
        token: () => signCollabToken({ userId: a.user.id, teamId: a.team.id, pageId: id, role: 'owner', readOnly: false }, inject('collabSecret')),
      })
      provider.attach()
      cleanups.push(() => { provider.destroy(); socket.destroy() })
    })
    await ready
    const fragment = tab.getXmlFragment('default')
    ;((fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(2, ' tapé')
    const first = (await expect.poll(async () => (await ok('get_page', { page_id: id })).markdown as string).toContain('un tapé')) as unknown
    void first
    const deux = (await ok('get_page', { page_id: id, nested_ids: true })).blocks.find((block: { text: string }) => block.text === 'deux').id
    await ok('update_block', { page_id: id, block_id: deux, markdown: 'remplacé' })
    await expect.poll(() => fragment.toString()).toContain('remplacé')
    expect(fragment.toString()).toContain('un tapé')
    await ok('update_page', { page_id: id, title: 'Renommée' })
    await expect.poll(() => messages).toContain('meta-changed')
  })
})

describe('databases', () => {
  it('describes fields and reads what a program writes', async () => {
    const { databases } = await ok('list_databases')
    expect(databases).toMatchObject([{ id: baseA, title: 'Projets', rows: 0, fields: [{ name: 'Nom' }, { name: 'Statut', options: ['À faire', 'Terminé'] }, { name: 'Budget', type: 'currency' }, {}, {}, {}, {}] }])
    const { rows } = await ok('upsert_rows', {
      database_id: baseA, create_options: true,
      rows: [
        { values: { 'Nom': 'Refonte', 'statut': 'à faire', 'Budget': '12 750 €', 'Échéance': '2026-12-12', 'Client': 'Hôte', 'Tags': ['web', 'urgent'], 'Fait': true } },
        { values: { [F.name]: 'Audit', 'Budget': 4250, 'Tags': 'web' } },
      ],
    })
    expect(rows[0].values).toEqual({ 'Nom': 'Refonte', 'Statut': 'À faire', 'Budget': 12750, 'Échéance': '2026-12-12', 'Client': [{ id: homeA, title: 'Hôte' }], 'Tags': ['web', 'urgent'], 'Fait': true })
    expect(rows[1].values).toMatchObject({ Nom: 'Audit', Statut: null, Tags: ['web'], Fait: false })
    await ok('upsert_rows', { database_id: baseA, rows: [{ id: rows[1].id, values: { Statut: 'Terminé', Tags: null } }] })
    const all = await ok('query_database', { database_id: baseA })
    expect(all).toMatchObject({ total: 2, next_offset: null })
    expect(all.rows[1].values).toMatchObject({ Nom: 'Audit', Budget: 4250, Statut: 'Terminé', Tags: [] })
    expect(all.fields[5].options).toEqual(['web', 'urgent'])
  })
  it('filters, sorts, pages', async () => {
    const names = async (args: object) => (await ok('query_database', { database_id: baseA, ...args })).rows.map((row: { values: { Nom: string } }) => row.values.Nom)
    const filter = (field: string, operator: string, value?: unknown) => ({ filter: { conditions: [{ field, operator, value }] } })
    expect(await names(filter('Budget', 'gt', 5000))).toEqual(['Refonte'])
    expect(await names(filter('Statut', 'is', 'terminé'))).toEqual(['Audit'])
    expect(await names(filter('Tags', 'contains', 'urgent'))).toEqual(['Refonte'])
    expect(await names(filter('Client', 'contains', 'Hôte'))).toEqual(['Refonte'])
    expect(await names(filter('Échéance', 'empty'))).toEqual(['Audit'])
    expect(await names(filter('Fait', 'is', true))).toEqual(['Refonte'])
    expect(await names({ sorts: [{ field: 'Budget' }] })).toEqual(['Audit', 'Refonte'])
    expect(await names({ search: 'refon' })).toEqual(['Refonte'])
    expect(await names({ limit: 1, offset: 1 })).toEqual(['Audit'])
    expect(await names({ view: 'tableau' })).toHaveLength(2)
    for (const [args, message] of [[filter('Nope', 'is', 1), 'Fields: Nom'], [filter('Budget', 'contains', 1), 'accepts'], [filter('Statut', 'is', 'x'), 'Options'], [{ view: 'x' }, 'Views']] as const) {
      const result = await call(clientA, 'query_database', { database_id: baseA, ...args })
      expect([result.error, result.text.includes(message)], result.text).toEqual([true, true])
    }
  })
  it('writes all rows or none', async () => {
    for (const values of [{ Statut: 'Inconnu' }, { Budget: 'beaucoup' }, { 'Échéance': '12/12/2026' }, { Client: 'Personne' }, { Nope: 1 }]) {
      expect((await call(clientA, 'upsert_rows', { database_id: baseA, rows: [{ values: { Nom: 'Avant' } }, { values }] })).error, JSON.stringify(values)).toBe(true)
    }
    expect((await ok('query_database', { database_id: baseA })).total).toBe(2)
  })
  it('rows are found by the search, as they change', async () => {
    const search = async (q: string) => (await a.request('GET', a.api(`/search?q=${encodeURIComponent(q)}`))).data.filter((item: { kind: string }) => item.kind === 'row')
    expect(await search('refonte')).toMatchObject([{ title: 'Refonte', databaseTitle: 'Projets', databaseId: baseA, snippet: expect.stringContaining('\u0001Refonte\u0002') }])
    expect(await search('termine')).toMatchObject([{ title: 'Audit' }])
    const read = async () => (await a.request('GET', a.api(`/databases/${baseA}`))).data
    const status = (await read()).fields.find((field: { id: string }) => field.id === F.status)
    const field = { ...status, options: status.options.map((item: { name: string }) => (item.name === 'Terminé' ? { ...item, name: 'Livré' } : item)) }
    await a.request('PUT', a.api(`/databases/${baseA}/fields/${F.status}`), { field })
    expect(await search('termine')).toEqual([])
    expect(await search('livre')).toMatchObject([{ title: 'Audit' }])
    await a.request('DELETE', a.api(`/databases/${baseA}/fields/${F.status}`))
    expect(await search('livre')).toEqual([])
    expect((await ok('search_pages', { query: 'refonte' })).rows).toMatchObject([{ title: 'Refonte', database: 'Projets' }])
    await a.request('DELETE', a.api(`/pages/${homeA}`))
    expect(await search('refonte')).toEqual([])
    expect((await call(clientA, 'upsert_rows', { database_id: baseA, rows: [{ values: { Nom: 'x' } }] })).error).toBe(true)
    await a.request('POST', a.api(`/trash/${homeA}/restore`))
    expect(await search('refonte')).toHaveLength(1)
  })
})

describe('database structure', () => {
  const text = (name: string) => ({ name, type: 'text' })
  const refused = async (name: string, args: object, message: string) => {
    const result = await call(clientA, name, args)
    expect([result.error, result.text.includes(message)], result.text).toEqual([true, true])
  }
  const count = async () => (await ok('list_databases')).databases.length as number

  it('creates a database where asked, ready for rows', async () => {
    const { id } = await ok('create_page', { title: 'Suivi', markdown: 'un\n\ndeux' })
    const first = (await ok('get_page', { page_id: id, nested_ids: true })).blocks[0].id
    const made = await ok('create_database', {
      page_id: id, title: 'Clients', icon: 'rocket', after_block_id: first,
      fields: [text('Nom'), { name: 'Statut', type: 'select', options: ['Prospect', 'Actif', 'actif'] }, { name: 'Montant', type: 'currency', currency: 'CHF' }, { name: 'Page', type: 'relation' }],
    })
    expect(made).toMatchObject({ title: 'Clients', page_id: id, url: `${baseUrl}/t/${a.team.slug}/d/${made.id}`, views: [{ name: 'Tableau', type: 'table' }] })
    expect(made.fields).toMatchObject([{ name: 'Nom', type: 'text' }, { options: ['Prospect', 'Actif'] }, { currency: 'CHF' }, { type: 'relation' }])
    const page = await ok('get_page', { page_id: id })
    expect(page.markdown).toContain(`<!-- id: ${made.block_id} -->\n[Clients](folio-database:${made.id} "folio:database")`)
    expect(page.markdown.indexOf('un')).toBeLessThan(page.markdown.indexOf('folio-database'))
    expect(page.markdown.indexOf('folio-database')).toBeLessThan(page.markdown.indexOf('deux'))
    const { rows } = await ok('upsert_rows', { database_id: made.id, rows: [{ values: { Nom: 'Durand', Statut: 'actif', Montant: '12,50', Page: 'Suivi' } }] })
    expect(rows[0].values).toEqual({ Nom: 'Durand', Statut: 'Actif', Montant: 12.5, Page: [{ id, title: 'Suivi' }] })
  })

  it('creates, writes, reads and filters a relation to another database', async () => {
    const { id } = await ok('create_page', { title: 'Facturation' })
    const companies = await ok('create_database', { page_id: id, title: 'Entreprises', fields: [text('Nom')] })
    const { rows: [company] } = await ok('upsert_rows', { database_id: companies.id, rows: [{ values: { Nom: 'Atelier Durand' } }] })
    const link = { name: 'Entreprise', type: 'rowRelation', target_database_id: companies.id }
    const invoices = await ok('create_database', { page_id: id, title: 'Factures', fields: [text('Nom'), link] })
    expect(invoices.fields[1]).toMatchObject(link)
    const { rows: [invoice] } = await ok('upsert_rows', { database_id: invoices.id, rows: [{ values: { Nom: 'F-001', Entreprise: [company.id] } }] })
    expect(invoice.values.Entreprise).toEqual([{ id: company.id, database_id: companies.id, title: 'Atelier Durand' }])
    await refused('upsert_rows', { database_id: invoices.id, rows: [{ values: { Nom: 'F-002', Entreprise: [invoice.id] } }] }, 'Not found')
    const found = await ok('query_database', { database_id: invoices.id, search: 'durand', filter: { conditions: [{ field: 'Entreprise', operator: 'contains', value: company.id }] } })
    expect(found.rows).toEqual([invoice])
    const changed = await ok('update_database', { database_id: invoices.id, update_fields: [{ field: 'Entreprise', name: 'Client' }] })
    expect(changed.fields[1]).toMatchObject({ ...link, name: 'Client' })
  })

  it('configures lookups and reads current values from multiple linked rows', async () => {
    const { id } = await ok('create_page', { title: 'Annuaire' })
    const companies = await ok('create_database', { page_id: id, title: 'Entreprises', fields: [text('Nom'), text('SIRET'), { name: 'Effectif', type: 'number' }] })
    const { rows: [first, second] } = await ok('upsert_rows', { database_id: companies.id, rows: [
      { values: { Nom: 'Atelier', SIRET: '00123456789012', Effectif: 12 } },
      { values: { Nom: 'Studio', SIRET: '00543210987654', Effectif: 0 } },
    ] })
    const lookup = { relation_field: 'Entreprise', source_field_id: companies.fields[1].id }
    const invoices = await ok('create_database', { page_id: id, title: 'Factures', fields: [
      text('Nom'), { name: 'SIRET', type: 'lookup', lookup },
      { name: 'Entreprise', type: 'rowRelation', target_database_id: companies.id },
    ] })
    const { rows: [invoice] } = await ok('upsert_rows', { database_id: invoices.id, rows: [{ values: { Nom: 'F-001', Entreprise: [second.id, first.id] } }] })
    expect(invoice.values.SIRET).toEqual(['00543210987654', '00123456789012'])
    await refused('upsert_rows', { database_id: invoices.id, rows: [{ id: invoice.id, values: { SIRET: null } }] }, 'read-only')
    await ok('upsert_rows', { database_id: companies.id, rows: [{ id: first.id, values: { SIRET: '00666666666666' } }] })
    const query = () => ok('query_database', { database_id: invoices.id })
    const found = await ok('query_database', { database_id: invoices.id, filter: { conditions: [{ field: 'SIRET', operator: 'contains', value: '6666' }] } })
    expect(found.rows[0].values.SIRET).toEqual(['00543210987654', '00666666666666'])
    await ok('update_database', { database_id: invoices.id, update_fields: [{ field: 'SIRET', name: 'Effectifs', lookup: { ...lookup, source_field_id: companies.fields[2].id } }] })
    expect((await query()).rows[0].values.Effectifs).toEqual([0, 12])
    await a.request('DELETE', a.api(`/databases/${companies.id}/fields/${companies.fields[2].id}`))
    expect((await query()).rows[0].values.Effectifs).toEqual([])
  })

  it('refuses without leaving a database behind', async () => {
    const before = await count()
    const base = { page_id: homeA, title: 'x' }
    await refused('create_database', { ...base, fields: [text('Nom')], after_block_id: crypto.randomUUID() }, 'No block')
    await refused('create_database', { ...base, fields: [text('Nom')], after_block_id: crypto.randomUUID(), position: 'end' }, 'only one')
    await refused('create_database', { ...base, fields: [{ name: 'Nom', type: 'date' }] }, 'must be a text')
    await refused('create_database', { ...base, fields: [text('Nom'), text('nom ')] }, 'own name')
    await refused('create_database', { ...base, fields: [text('Nom'), { name: 'D', type: 'date', options: ['x'] }] }, 'no options')
    await refused('create_database', { ...base, fields: [text('Nom'), { name: 'D', type: 'number', currency: 'EUR' }] }, 'no currency')
    for (const fields of [[], [text(' ')], [text('\u0000')], [{ name: 'x', type: 'nope' }], Array.from({ length: 51 }, (_, i) => text(`f${i}`))]) expect((await call(clientA, 'create_database', { ...base, fields })).error).toBe(true)
    expect(await count()).toBe(before)
  })

  it('renames, adds and changes fields, and keeps the values', async () => {
    const { id } = await ok('create_page', { title: 'Structure' })
    const made = await ok('create_database', { page_id: id, title: 'S', fields: [text('Nom'), text('Prix'), text('Étiquettes'), { name: 'Statut', type: 'select', options: ['A'] }] })
    await ok('upsert_rows', { database_id: made.id, rows: [{ values: { Nom: 'un', Prix: '12,50 €', Étiquettes: 'web, print', Statut: 'A' } }, { values: { Nom: 'deux' } }] })
    const changed = await ok('update_database', {
      database_id: made.id, title: 'Structure 2', add_fields: [{ name: 'Fait', type: 'checkbox' }],
      update_fields: [{ field: 'prix', name: 'Tarif', type: 'currency' }, { field: 'Étiquettes', type: 'multiSelect' }, { field: 'Statut', type: 'multiSelect', add_options: ['a', 'B'] }],
    })
    expect(changed.title).toBe('Structure 2')
    expect(changed.fields.map((field: { name: string, type: string }) => [field.name, field.type])).toEqual([['Nom', 'text'], ['Tarif', 'currency'], ['Étiquettes', 'multiSelect'], ['Statut', 'multiSelect'], ['Fait', 'checkbox']])
    expect(changed.fields.map((field: { id: string }) => field.id).slice(0, 4)).toEqual(made.fields.map((field: { id: string }) => field.id))
    expect(changed.fields[3].options).toEqual(['A', 'B'])
    expect((await ok('query_database', { database_id: made.id })).rows[0].values).toEqual({ Nom: 'un', Tarif: 12.5, Étiquettes: ['web', 'print'], Statut: ['A'], Fait: false })
  })

  it('changes everything or nothing, and never loses a value', async () => {
    const { id } = await ok('create_page', { title: 'Pertes' })
    const made = await ok('create_database', { page_id: id, title: 'P', fields: [text('Nom'), text('Note'), { name: 'Statut', type: 'select', options: ['A'] }] })
    await ok('upsert_rows', { database_id: made.id, rows: [{ values: { Nom: 'un', Note: '12 pommes', Statut: 'A' } }] })
    const update = (args: object) => ({ database_id: made.id, title: 'changé', add_fields: [text('Ajouté')], ...args })
    const read = async () => (await a.request('GET', a.api(`/databases/${made.id}`))).data
    const before = await read()
    for (const type of ['number', 'date', 'relation', 'checkbox']) await refused('update_database', update({ update_fields: [{ field: 'Note', type }] }), 'without losing')
    await refused('update_database', update({ update_fields: [{ field: 'Nom', type: 'number' }] }), 'stays a text')
    await refused('update_database', update({ update_fields: [{ field: 'Statut', type: 'text' }] }), 'options would be deleted')
    await refused('update_database', update({ update_fields: [{ field: 'Note', name: 'nom' }] }), 'own name')
    await refused('update_database', update({ update_fields: [{ field: 'Note', name: 'Ajouté' }] }), 'own name')
    await refused('update_database', update({ update_fields: [{ field: 'Note', name: 'a' }, { field: 'note', name: 'b' }] }), 'once per call')
    await refused('update_database', update({ update_fields: [{ field: 'Nope', name: 'a' }] }), 'No field')
    await refused('update_database', { database_id: made.id }, 'Give a title')
    const view = { ...before.views[0], filter: { match: 'all', conditions: [{ id: crypto.randomUUID(), fieldId: before.fields[2].id, operator: 'isNot', value: before.fields[2].options[0].id }] } }
    await a.request('PUT', a.api(`/databases/${made.id}/views/${view.id}`), { view })
    await refused('update_database', update({ update_fields: [{ field: 'Statut', type: 'multiSelect' }] }), 'filters on')
    expect(await read()).toEqual({ ...before, views: [view] })
    await a.request('DELETE', a.api(`/pages/${id}`))
    expect((await call(clientA, 'update_database', update({}))).error).toBe(true)
  })
})

describe('files', () => {
  const base64 = png.toString('base64')
  const refused = async (name: string, args: object, message: string) => {
    const result = await call(clientA, name, args)
    expect([result.error, result.text.includes(message)], result.text).toEqual([true, true])
  }
  const get = async (fileId: string) => (await clientA.callTool({ name: 'get_file', arguments: { file_id: fileId } })) as { isError?: boolean, content: { type: string, text?: string, data?: string, mimeType?: string }[] }

  it('adds an image where asked, lists it and shows it', async () => {
    const { id } = await ok('create_page', { title: 'Images', markdown: 'un\n\ndeux' })
    const first = (await ok('get_page', { page_id: id, nested_ids: true })).blocks[0].id
    // The bytes decide, not the name nor the type given.
    const made = await ok('add_file', { page_id: id, data: `data:image/jpeg;base64,${base64}`, filename: '../a/b.jpg', mime: 'text/html', caption: 'Deux couleurs', after_block_id: first })
    expect(made).toMatchObject({ kind: 'image', mime: 'image/png', name: '.. a b.jpg', size: png.length })
    expect(await markdownOf(id)).toBe(`un\n\n![Deux couleurs](folio-file:${made.file_id})\n\ndeux`)
    expect(await ok('list_files', { page_id: id })).toMatchObject({ cover: null, files: [{ block_id: made.block_id, file_id: made.file_id, kind: 'image', caption: 'Deux couleurs' }] })
    const read = await get(made.file_id)
    expect(read.content[1]).toEqual({ type: 'image', data: base64, mimeType: 'image/png' })
    const download = await fetch(JSON.parse(read.content[0]!.text!).download_url)
    expect([download.status, download.headers.get('content-disposition')!.startsWith('attachment')]).toEqual([200, true])
    expect(Buffer.from(await download.arrayBuffer()).equals(png)).toBe(true)
    // In the app too, and under the prefix of the team.
    expect((await a.request('GET', a.api(`/files/${made.file_id}`))).headers.get('location')).toContain(`/teams/${a.team.id}/files/${made.file_id}`)
    await ok('update_block', { page_id: id, block_id: made.block_id, markdown: `![Autre](folio-file:${made.file_id} "width=200")` })
    expect((await ok('list_files', { page_id: id })).files).toMatchObject([{ block_id: made.block_id, caption: 'Autre' }])
    await ok('delete_block', { page_id: id, block_id: made.block_id })
    expect((await ok('list_files', { page_id: id })).files).toEqual([])
    // Shown again, on another page.
    await ok('add_file', { page_id: homeA, file_id: made.file_id })
    expect((await ok('list_files', { page_id: homeA })).files).toMatchObject([{ file_id: made.file_id }])
  })

  it('takes a file sent straight to the storage, once it is complete', async () => {
    const { id } = await ok('create_page', { title: 'Fichiers' })
    const body = 'bonjour é'
    const size = Buffer.byteLength(body)
    const upload = await ok('create_upload', { page_id: id, filename: 'été.txt', mime: 'text/plain', size })
    await refused('add_file', { page_id: id, file_id: upload.file_id }, 'not complete')
    await refused('get_file', { file_id: upload.file_id }, 'not been uploaded')
    expect((await fetch(upload.upload_url, { method: 'PUT', body: `${body}plus`, headers: upload.headers })).status).toBe(403)
    expect((await fetch(upload.upload_url, { method: 'PUT', body, headers: upload.headers })).status).toBe(200)
    const made = await ok('add_file', { page_id: id, file_id: upload.file_id })
    expect(made).toMatchObject({ kind: 'file', name: 'été.txt', mime: 'text/plain', size })
    expect((await get(upload.file_id)).content[1]).toEqual({ type: 'text', text: body })
    expect((await ok('get_page', { page_id: id })).markdown).toContain(`[été.txt](folio-file:${upload.file_id} "folio:file size=${size} mime=text/plain")`)
    const video = await ok('create_upload', { page_id: id, filename: 'v.mp4', mime: 'video/mp4', size: 4 })
    await fetch(video.upload_url, { method: 'PUT', body: 'abcd', headers: video.headers })
    expect(await ok('add_file', { page_id: id, file_id: video.file_id })).toMatchObject({ kind: 'video' })
    expect((await get(video.file_id)).content).toHaveLength(1)
    // Announced as an image, but not one: never sent as an image.
    const fake = await ok('create_upload', { page_id: id, filename: 'x.png', mime: 'image/png', size: 4 })
    await fetch(fake.upload_url, { method: 'PUT', body: 'abcd', headers: fake.headers })
    await ok('add_file', { page_id: id, file_id: fake.file_id })
    expect((await get(fake.file_id)).content).toHaveLength(1)
  })

  it('refuses what is not valid, and stores nothing', async () => {
    const { id } = await ok('create_page', { title: 'Refus' })
    const base = { page_id: id, filename: 'x' }
    const text = Buffer.from('texte').toString('base64')
    await refused('add_file', { ...base, data: base64, after_block_id: crypto.randomUUID() }, 'No block')
    await refused('add_file', { ...base, data: base64, after_block_id: crypto.randomUUID(), position: 'end' }, 'only one')
    await refused('add_file', base, 'exactly one')
    await refused('add_file', { ...base, data: base64, url: 'https://example.com/a.png' }, 'exactly one')
    await refused('add_file', { page_id: id, data: base64 }, 'filename')
    await refused('add_file', { ...base, data: 'pas du base64 !' }, 'base64')
    await refused('add_file', { ...base, data: '' }, 'base64')
    await refused('add_file', { ...base, data: text, mime: 'image/png' }, 'not a valid image')
    await refused('add_file', { ...base, data: text, mime: 'text/plain', caption: 'x' }, 'caption')
    await refused('add_file', { ...base, data: 'A'.repeat(3_600_000) }, 'Too large')
    await refused('create_upload', { page_id: id, filename: 'x.png', mime: 'image/png', size: 26 * 1024 * 1024 }, 'too large')
    for (const args of [{ mime: 'text/html; x', size: 1 }, { mime: 'text/plain', size: 0 }, { mime: 'application/zip', size: 201 * 1024 * 1024 }]) expect((await call(clientA, 'create_upload', { page_id: id, filename: 'x', ...args })).error).toBe(true)
    const client = new pg.Client({ connectionString: inject('databaseUrl') })
    await client.connect()
    try {
      await client.query('begin')
      await client.query(`select set_config('app.team_id', $1, true)`, [a.team.id])
      expect((await client.query('select 1 from files where page_id = $1', [id])).rowCount).toBe(0)
      await client.query('rollback')
    }
    finally { await client.end() }
  })

  it('never reaches an address inside the network', async () => {
    const port = new URL(baseUrl).port
    for (const url of [`${baseUrl}/api/health`, `http://localhost:${port}/`, 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://192.168.1.1/a.png', 'http://2130706433/', 'http://user@127.0.0.1/']) await refused('add_file', { page_id: homeA, url }, 'cannot be read')
    for (const url of ['file:///etc/passwd', 'ftp://example.com/a', 'javascript:alert(1)', 'x']) await refused('add_file', { page_id: homeA, url }, 'cannot be read')
  })

  it('a file of another team written in a page stays unknown; a trashed one too', async () => {
    const { id } = await ok('create_page', { title: 'Copie', markdown: `![x](folio-file:${fileB})\n\n![y](folio-file:nope)` })
    expect((await ok('list_files', { page_id: id })).files).toEqual([])
    expect(await call(clientA, 'get_file', { file_id: fileB })).toMatchObject({ error: true, text: 'Not found.' })
    const made = await ok('add_file', { page_id: id, data: base64, filename: 'x.png' })
    expect((await get(made.file_id)).isError).toBeFalsy()
    await a.request('DELETE', a.api(`/pages/${id}`))
    expect(await call(clientA, 'get_file', { file_id: made.file_id })).toMatchObject({ error: true, text: 'Not found.' })
    expect(await call(clientA, 'add_file', { page_id: homeA, file_id: made.file_id })).toMatchObject({ error: true, text: 'Not found.' })
  })

  it('fills the file and image fields of a database, and text on several lines', async () => {
    const { id } = await ok('create_page', { title: 'Inventaire' })
    const made = await ok('create_database', { page_id: id, title: 'Objets', fields: [{ name: 'Nom', type: 'text' }, { name: 'Notes', type: 'text', multiline: true }, { name: 'Pièces', type: 'file' }, { name: 'Photos', type: 'image' }] })
    expect(made.fields).toMatchObject([{ name: 'Nom' }, { name: 'Notes', multiline: true }, { name: 'Pièces', type: 'file' }, { name: 'Photos', type: 'image' }])
    await refused('create_database', { page_id: id, title: 'x', fields: [{ name: 'Nom', type: 'text' }, { name: 'N', type: 'number', multiline: true }] }, 'several lines')
    // Stored without being shown in the page.
    const before = await markdownOf(id)
    const photo = await ok('add_file', { page_id: id, data: base64, filename: 'chaise.png', in_page: false })
    expect(await markdownOf(id)).toBe(before)
    await refused('add_file', { page_id: id, data: base64, filename: 'x.png', in_page: false, position: 'end' }, 'no place')
    const body = 'facture'
    const upload = await ok('create_upload', { page_id: id, filename: 'facture.txt', mime: 'text/plain', size: body.length })
    const write = (values: object) => call(clientA, 'upsert_rows', { database_id: made.id, rows: [{ values: { Nom: 'Chaise', ...values } }] })
    expect((await write({ Pièces: [upload.file_id] })).text).toContain('not complete')
    await fetch(upload.upload_url, { method: 'PUT', body, headers: upload.headers })
    const { rows: [row] } = await ok('upsert_rows', { database_id: made.id, rows: [{ values: { Nom: 'Chaise', Notes: 'bois\nchêne', Pièces: [upload.file_id, photo.file_id], Photos: photo.file_id } }] })
    expect(row.values).toEqual({
      Nom: 'Chaise', Notes: 'bois\nchêne',
      Pièces: [{ file_id: upload.file_id, name: 'facture.txt', mime: 'text/plain', size: body.length }, { file_id: photo.file_id, name: 'chaise.png', mime: 'image/png', size: png.length }],
      Photos: [{ file_id: photo.file_id, name: 'chaise.png', mime: 'image/png', size: png.length }],
    })
    // A text is not an image; a file of another page, of another team, or no file at all, is refused.
    expect((await write({ Photos: [upload.file_id] })).error).toBe(true)
    const elsewhere = await ok('add_file', { page_id: homeA, data: base64, filename: 'x.png', in_page: false })
    expect((await write({ Pièces: [elsewhere.file_id] })).text).toContain('another page')
    for (const given of [fileB, pendingB, 'chaise.png']) expect((await write({ Pièces: [given] })).error, given).toBe(true)
    expect((await ok('query_database', { database_id: made.id })).total).toBe(1)
    // Text on several lines, but never the title; images can become files, not text.
    await refused('update_database', { database_id: made.id, update_fields: [{ field: 'Nom', multiline: true }] }, 'one line')
    expect((await ok('update_database', { database_id: made.id, update_fields: [{ field: 'Notes', multiline: false }, { field: 'Photos', type: 'file' }] })).fields).toMatchObject([{ name: 'Nom' }, { name: 'Notes', type: 'text' }, { name: 'Pièces' }, { name: 'Photos', type: 'file' }])
    expect((await ok('list_databases')).databases.find((item: { id: string }) => item.id === made.id).fields[1]).not.toHaveProperty('multiline')
    await refused('update_database', { database_id: made.id, update_fields: [{ field: 'Photos', type: 'text' }] }, 'without losing')
    expect((await ok('query_database', { database_id: made.id, filter: { conditions: [{ field: 'Photos', operator: 'notEmpty' }] } })).total).toBe(1)
  })
})

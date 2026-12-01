import pg from 'pg'
import { afterAll, beforeAll, expect, inject, it } from 'vitest'
import { createDatabase } from '../../packages/db/src/index.ts'
import { contentFromJson } from '../../packages/editor/src/index.ts'
import { ApiClient } from '../support/client.ts'

const client = new pg.Client({ connectionString: inject('databaseUrl') })
const database = createDatabase(inject('databaseUrl'))
let a: ApiClient
let b: ApiClient
let page: string
beforeAll(async () => {
  await client.connect()
  a = await ApiClient.register(inject('baseUrl'), 'ada')
  b = await ApiClient.register(inject('baseUrl'), 'bea')
  page = (await b.request('POST', b.api('/pages'), { title: 'B' })).data.id
})
afterAll(() => Promise.all([client.end(), database.close()]))

const scoped = async (teamId: string, query: string, params: unknown[] = []) => {
  await client.query('begin')
  try {
    await client.query(`select set_config('app.team_id', $1, true)`, [teamId])
    return await client.query(query, params)
  }
  finally { await client.query('rollback') }
}

it('every business table has an indexed, mandatory team_id and forced row level security', async () => {
  const { rows } = await client.query(`
    select c.relname as name, c.relrowsecurity and c.relforcerowsecurity as rls,
      (select a.attnotnull from pg_attribute a where a.attrelid = c.oid and a.attname = 'team_id') as team_id,
      exists (select 1 from pg_index i join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
        where i.indrelid = c.oid and a.attname = 'team_id') as indexed
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`)
  expect(rows.length).toBeGreaterThanOrEqual(5)
  for (const { name, rls, team_id: teamId, indexed } of rows) {
    if (name === 'users') continue
    expect(rls, `${name}: RLS`).toBe(true)
    if (name === 'teams') continue
    expect(teamId, `${name}: team_id not null`).toBe(true)
    expect(indexed, `${name}: team_id index`).toBe(true)
  }
})

it('the application role cannot bypass RLS', async () => {
  await database.assertRestrictedRole()
})

it('sees nothing without a scope', async () => {
  for (const table of ['pages', 'files', 'favorites', 'databases', 'database_rows', 'shares', 'api_tokens', 'oauth_grants', 'oauth_tokens', 'teams', 'team_members']) {
    expect((await client.query(`select 1 from ${table}`)).rowCount).toBe(0)
  }
})

it('RLS alone blocks reads and writes across teams', async () => {
  expect((await scoped(a.team.id, 'select 1 from pages where id = $1', [page])).rowCount).toBe(0)
  expect((await scoped(a.team.id, `update pages set title = 'x' where id = $1`, [page])).rowCount).toBe(0)
  expect((await scoped(a.team.id, 'delete from pages where id = $1', [page])).rowCount).toBe(0)
  await expect(scoped(a.team.id, `insert into pages (team_id, ydoc, content_json) values ($1, '', '{}')`, [b.team.id])).rejects.toThrow(/row-level security/)
  // Nobody can join another team by inserting a membership.
  await expect(scoped(a.team.id, `insert into team_members (team_id, user_id, role) values ($1, $2, 'owner')`, [b.team.id, a.user.id])).rejects.toThrow(/row-level security/)
})

it('a page cannot have a parent in another team', async () => {
  await expect(scoped(a.team.id, `insert into pages (team_id, parent_id, ydoc, content_json) values ($1, $2, '', '{}')`, [a.team.id, page])).rejects.toThrow(/pages_parent_fk/)
})

it('a database stays in the team of its page, a row in the team of its database', async () => {
  const id = crypto.randomUUID()
  const base = (team: string) => scoped(team, `insert into databases (id, team_id, page_id, fields, views) values ($1, $2, $3, '[]', '[]')`, [id, team, page])
  await expect(base(a.team.id)).rejects.toThrow(/databases_page_fk/)
  await expect(scoped(a.team.id, `insert into databases (team_id, page_id, fields, views) values ($1, $2, '[]', '[]')`, [b.team.id, page])).rejects.toThrow(/row-level security/)
  const field = { id: crypto.randomUUID(), name: 'Nom', type: 'text' }
  const view = { id: crypto.randomUUID(), name: 'Vue', type: 'table' }
  await database.withTeam(b.team.id, t => t.databases.create({ id, pageId: page, title: 'B', fields: [field], views: [view] }))
  await expect(scoped(a.team.id, `insert into database_rows (team_id, database_id, position, values) values ($1, $2, 1, '{}')`, [a.team.id, id])).rejects.toThrow(/database_rows_database_fk/)
  expect((await scoped(a.team.id, 'select 1 from databases where id = $1', [id])).rowCount).toBe(0)
  for (const run of [(t: Parameters<Parameters<typeof database.withTeam>[1]>[0]) => t.databases.get(id), (t: Parameters<Parameters<typeof database.withTeam>[1]>[0]) => t.databases.remove(id)]) {
    await expect(database.withTeam(a.team.id, async t => { await run(t) })).rejects.toThrow('not_found')
  }
  expect(await database.withTeam(a.team.id, t => t.databases.list())).toEqual([])
  await database.withTeam(b.team.id, t => t.databases.remove(id))
})

it('a link only opens itself: no list, no write, no other team', async () => {
  const share = await database.withTeam(b.team.id, t => t.shares.save(page, b.user.id, {}))
  await expect(scoped(a.team.id, `insert into shares (team_id, page_id, slug) values ($1, $2, 'x')`, [a.team.id, page])).rejects.toThrow(/shares_page_fk/)
  const asVisitor = async (slug: string, query: string) => {
    await client.query('begin')
    try {
      await client.query(`select set_config('app.team_id', '', true), set_config('app.share_slug', $1, true)`, [slug])
      return await client.query(query)
    }
    finally { await client.query('rollback') }
  }
  expect((await asVisitor(share.slug, 'select slug from shares')).rows).toEqual([{ slug: share.slug }])
  for (const slug of ['', '%', 'x']) expect((await asVisitor(slug, 'select 1 from shares')).rowCount).toBe(0)
  expect((await asVisitor(share.slug, 'update shares set enabled = false')).rowCount).toBe(0)
  expect((await asVisitor(share.slug, 'delete from shares')).rowCount).toBe(0)
  for (const table of ['pages', 'files', 'databases', 'teams', 'team_members']) expect((await asVisitor(share.slug, `select 1 from ${table}`)).rowCount).toBe(0)
  // A team sees its own links only, whatever link was read before on the same connection.
  expect(await database.publicShare(share.slug)).toMatchObject({ pageId: page })
  expect((await scoped(a.team.id, 'select 1 from shares')).rowCount).toBe(0)
  await expect(database.withTeam(a.team.id, t => t.shares.get(page))).rejects.toThrow('not_found')
  await expect(database.withTeam(a.team.id, t => t.shares.revoke(page))).rejects.toThrow('not_found')
  await database.withTeam(b.team.id, t => t.shares.revoke(page))
  expect(await database.publicShare(share.slug)).toBeNull()
  // Publishing twice at once makes one link.
  const both = await Promise.all([1, 2].map(() => database.withTeam(b.team.id, t => t.shares.save(page, b.user.id, {}))))
  expect(both[0]!.slug).toBe(both[1]!.slug)
  expect(both[0]!.slug).not.toBe(share.slug)
  await database.withTeam(b.team.id, t => t.shares.revoke(page))
})

it('a favorite cannot cross teams, nor belong to someone outside of the team', async () => {
  const insert = (team: string, user: string, target: string) => scoped(team, 'insert into favorites (team_id, user_id, page_id) values ($1, $2, $3)', [team, user, target])
  await expect(insert(a.team.id, a.user.id, page)).rejects.toThrow(/favorites_page_fk/)
  await expect(insert(b.team.id, a.user.id, page)).rejects.toThrow(/favorites_member_fk/)
  await expect(scoped(a.team.id, 'insert into favorites (team_id, user_id, page_id) values ($1, $2, $3)', [b.team.id, b.user.id, page])).rejects.toThrow(/row-level security/)
})

it('a cover cannot be a file of another team', async () => {
  const id = crypto.randomUUID()
  await database.withTeam(b.team.id, t => t.files.create({ id, pageId: page, s3Key: `teams/${b.team.id}/files/${id}`, filename: 'a.png', mime: 'image/png', size: 1 }))
  await expect(scoped(a.team.id, `insert into pages (team_id, cover_file_id, ydoc, content_json) values ($1, $2, '', '{}')`, [a.team.id, id])).rejects.toThrow(/pages_cover_fk/)
})

it('deleting the file of a cover only clears the cover', async () => {
  const id = crypto.randomUUID()
  const covered = (await b.request('POST', b.api('/pages'), {})).data.id
  await database.withTeam(b.team.id, t => t.files.create({ id, pageId: covered, s3Key: `teams/${b.team.id}/files/${id}`, filename: 'a.png', mime: 'image/png', size: 1 }))
  await database.withTeam(b.team.id, async (t) => {
    await t.files.confirm(id)
    await t.pages.setCover(covered, id)
    await t.files.remove(id)
    expect((await t.pages.get(covered)).coverFileId).toBeNull()
    await t.pages.trash(covered)
    await t.pages.purge(covered)
  })
})

it('the data access layer filters by team and does not leak the scope between transactions', async () => {
  await expect(database.withTeam(a.team.id, t => t.pages.get(page))).rejects.toThrow('not_found')
  await expect(database.withTeam(a.team.id, t => t.pages.loadContent(page))).rejects.toThrow('not_found')
  await expect(database.withTeam(a.team.id, t => t.pages.storeContent(page, contentFromJson()))).rejects.toThrow('not_found')
  const [seenByA, seenByB] = await Promise.all([database.withTeam(a.team.id, t => t.pages.list()), database.withTeam(b.team.id, t => t.pages.list())])
  expect(seenByA).toEqual([])
  expect(seenByB.map(p => p.id)).toEqual([page])
})

it('handing over: purging a page keeps files shown by another page', async () => {
  const owner = (await b.request('POST', b.api('/pages'), {})).data.id
  const other = (await b.request('POST', b.api('/pages'), {})).data.id
  const ids = [crypto.randomUUID(), crypto.randomUUID()] as const
  await database.withTeam(b.team.id, async (t) => {
    for (const id of ids) await t.files.create({ id, pageId: owner, s3Key: `teams/${b.team.id}/files/${id}`, filename: 'a.png', mime: 'image/png', size: 1 })
    await t.pages.storeContent(other, contentFromJson({ type: 'doc', content: [{ type: 'image', attrs: { fileId: ids[0] } }] }))
    await t.pages.trash(owner)
    expect(await t.pages.purge(owner)).toEqual([`teams/${b.team.id}/files/${ids[1]}`])
    expect((await t.files.get(ids[0])).pageId).toBe(other)
  })
})

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import * as Y from 'yjs'
import { createHistory, SESSION_GAP_MS, SESSION_STEP_MS } from '../../apps/collab/src/history.ts'
import { createDatabase } from '../../packages/db/src/index.ts'
import { contentFromJson, writeDocument } from '../../packages/editor/src/index.ts'
import { ApiClient } from '../support/client.ts'

const baseUrl = inject('baseUrl')
const database = createDatabase(inject('databaseUrl'))
const MINUTE = 60_000
let a: ApiClient
let b: ApiClient

const doc = (...texts: string[]) => ({ type: 'doc', content: texts.map((text, i) => ({ type: 'paragraph', attrs: { id: `00000000-0000-4000-8000-00000000000${i}` }, content: [{ type: 'text', text }] })) })
const ydocOf = (json: object) => {
  const ydoc = new Y.Doc()
  Y.applyUpdate(ydoc, contentFromJson(json).ydoc)
  return ydoc
}
const texts = (json: any): string[] => (json.content ?? []).map((node: any) => (node.content ?? []).map((child: any) => child.text).join(''))
const versions = async (client: ApiClient, page: string) => (await client.request('GET', client.api(`/pages/${page}/versions`))).data as { id: string, kind: string, authors: { name: string, agent?: string }[], createdAt: string }[]
const contentOf = async (client: ApiClient, page: string, id: string) => (await client.request('GET', client.api(`/pages/${page}/versions/${id}`))).data

beforeAll(async () => {
  a = await ApiClient.register(baseUrl, 'ana')
  b = await ApiClient.register(baseUrl, 'ben')
})
afterAll(() => database.close())

describe('when versions are kept', () => {
  async function setup() {
    const page = (await a.request('POST', a.api('/pages'), { title: 'Journal' })).data.id as string
    let clock = Date.parse('2026-06-01T10:00:00Z')
    const history = createHistory(database, () => clock)
    const name = `team:${a.team.id}:page:${page}`
    const ydoc = ydocOf(doc('début'))
    await history.loaded(name, a.team.id, page, ydoc, new Date(clock))
    const at = (minutes: number) => { clock = Date.parse('2026-06-01T10:00:00Z') + minutes * MINUTE }
    const write = async (minutes: number, ...lines: string[]) => {
      at(minutes)
      history.changed(name, { userId: a.user.id, name: 'ana' })
      writeDocument(ydoc, doc(...lines))
      await history.stored(name, doc(...lines))
    }
    return { page, history, name, ydoc, at, write }
  }

  it('after a pause, what the page said before, at the time it was', async () => {
    const { page, write } = await setup()
    await write(1, 'un')
    await write(2, 'un deux')
    expect(await versions(a, page)).toEqual([])
    await write(2 + SESSION_GAP_MS / MINUTE, 'un deux trois')
    const [version] = await versions(a, page)
    expect(version).toMatchObject({ kind: 'auto', authors: [{ name: 'ana' }], createdAt: '2026-06-01T10:02:00.000Z' })
    expect(texts((await contentOf(a, page, version!.id)).content)).toEqual(['un deux'])
  })
  it('regularly during a long session, never twice the same', async () => {
    const { page, write } = await setup()
    // Every 4 minutes, never a pause: a version every SESSION_STEP_MS.
    for (let minute = 1; minute <= 2 * SESSION_STEP_MS / MINUTE + 5; minute += 4) await write(minute, `ligne ${minute}`)
    expect((await versions(a, page)).length).toBe(2)
    await write(2 * SESSION_STEP_MS / MINUTE + 6, `ligne ${2 * SESSION_STEP_MS / MINUTE + 5}`)
    expect((await versions(a, page)).length).toBe(2)
  })
  it('before and after a program, with whom it acted for', async () => {
    const { page, history, name, ydoc, write, at } = await setup()
    await write(1, 'à la main')
    at(2)
    await history.programConnected(name, ydoc)
    history.changed(name, { userId: a.user.id, name: 'ana', agent: 'mcp' })
    writeDocument(ydoc, doc('à la main', 'par Claude'))
    await history.programDisconnected(name, ydoc, { userId: a.user.id, name: 'ana', agent: 'mcp' })
    const [after, before] = await versions(a, page)
    expect(before).toMatchObject({ kind: 'before', authors: [{ name: 'ana' }] })
    expect(after).toMatchObject({ kind: 'auto', authors: [{ name: 'ana', agent: 'mcp' }] })
    expect(texts((await contentOf(a, page, before!.id)).content)).toEqual(['à la main'])
    expect(texts((await contentOf(a, page, after!.id)).content)).toEqual(['à la main', 'par Claude'])
    // Nothing new: nothing kept.
    await history.programConnected(name, ydoc)
    await history.programDisconnected(name, ydoc, { userId: a.user.id, name: 'ana', agent: 'mcp' })
    expect(await versions(a, page)).toHaveLength(2)
  })
  it('keeps all of a week, then one a day, then one a month', async () => {
    const page = (await a.request('POST', a.api('/pages'), { title: 'Ancienne' })).data.id as string
    const now = new Date()
    // Noon (UTC) of a day so many days ago, give or take some hours: never across midnight, nor across a month.
    const day = (ago: number, hours = 0) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ago, 12 + hours))
    const month = (ago: number, days = 0) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - ago, 10 + days, 12))
    const recent = new Date(now.getTime() - 60_000)
    const dates = [month(14), month(14, 5), month(7), month(7, 3), day(30, -2), day(30, -1), day(30), day(8, -1), day(8), day(3, -1), day(3), recent]
    for (const [i, createdAt] of dates.entries()) {
      await database.withTeam(a.team.id, ({ versions }) => versions.add(page, { contentJson: doc(`v${i}`), kind: 'auto', authors: [] , createdAt }))
    }
    const kept = (await versions(a, page)).map(version => version.createdAt)
    expect(kept).toEqual([recent, day(3), day(3, -1), day(8), day(30), month(7, 3), month(14, 5)].map(date => date.toISOString()))
  })
})

describe('through the servers', () => {
  it('a program that writes leaves the page as it was in the history, and it can be restored', async () => {
    const page = (await a.request('POST', a.api('/pages'), { title: 'Avant' })).data.id as string
    const token = (await a.request('POST', a.api('/tokens'), { name: 'Test', write: true })).data.token as string
    const call = (name: string, args: object) => fetch(`${baseUrl}/mcp`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'authorization': `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }).then(response => response.json() as Promise<any>)
    await call('insert_blocks', { page_id: page, markdown: 'Premier jet' })
    await call('update_page', { page_id: page, markdown: 'Tout réécrit', title: 'Après' })
    const list = await versions(a, page)
    expect(list.map(version => version.kind)).toEqual(['auto', 'auto'])
    expect(list[0]!.authors).toEqual([{ id: a.user.id, name: 'ana', agent: 'mcp' }])
    const older = await contentOf(a, page, list[1]!.id)
    expect(texts(older.content)).toContain('Premier jet')

    expect((await a.request('POST', a.api(`/pages/${page}/versions/${list[1]!.id}/restore`))).status).toBe(200)
    const markdown = async () => ((await call('get_page', { page_id: page })).result.content[0].text as string)
    expect(await markdown()).toContain('Premier jet')
    expect(await markdown()).not.toContain('Tout réécrit')
    const after = await versions(a, page)
    expect(after[0]).toMatchObject({ kind: 'restored', authors: [{ name: 'ana', agent: 'restore' }] })
    expect(texts((await contentOf(a, page, after.find(version => version.kind === 'before')?.id ?? after[1]!.id)).content).join(' ')).toContain('Tout réécrit')
  })
  it('another team, a trashed page or an unknown version: the same 404', async () => {
    const page = (await a.request('POST', a.api('/pages'), { title: 'Privée' })).data.id as string
    const id = (await database.withTeam(a.team.id, ({ versions }) => versions.add(page, { contentJson: doc('secret'), kind: 'auto', authors: [] })))!
    for (const path of [`/pages/${page}/versions`, `/pages/${page}/versions/${id}`]) {
      expect((await b.request('GET', b.api(path))).status).toBe(404)
      expect((await b.request('GET', a.api(path))).status).toBe(404)
    }
    expect((await b.request('POST', b.api(`/pages/${page}/versions/${id}/restore`))).status).toBe(404)
    const other = (await a.request('POST', a.api('/pages'), { title: 'Autre' })).data.id as string
    expect((await a.request('GET', a.api(`/pages/${other}/versions/${id}`))).status).toBe(404)
    expect((await a.request('GET', a.api(`/pages/${page}/versions/${crypto.randomUUID()}`))).status).toBe(404)
    await a.request('DELETE', a.api(`/pages/${page}`))
    expect((await a.request('GET', a.api(`/pages/${page}/versions`))).status).toBe(404)
    expect((await a.request('POST', a.api(`/pages/${page}/versions/${id}/restore`))).status).toBe(404)
  })
  it('a file shown by a version outlives the page it was uploaded to', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const source = (await a.request('POST', a.api('/pages'), { title: 'Source' })).data.id as string
    const keeper = (await a.request('POST', a.api('/pages'), { title: 'Gardienne' })).data.id as string
    const created = (await a.request('POST', a.api('/files'), { pageId: source, filename: 'a.png', mime: 'image/png', size: png.length })).data
    await fetch(created.uploadUrl, { method: 'PUT', body: png, headers: { 'content-type': 'image/png' } })
    await a.request('POST', a.api(`/files/${created.id}/confirm`))
    await database.withTeam(a.team.id, ({ versions }) => versions.add(keeper, { contentJson: { type: 'doc', content: [{ type: 'image', attrs: { id: crypto.randomUUID(), fileId: created.id } }] }, kind: 'auto', authors: [] }))
    await a.request('DELETE', a.api(`/pages/${source}`))
    expect((await a.request('DELETE', a.api(`/trash/${source}`))).status).toBe(200)
    expect((await fetch(`${baseUrl}${a.api(`/files/${created.id}`)}`, { headers: { cookie: (a as any)['#cookie'] ?? '' }, redirect: 'manual' })).status).not.toBe(500)
    expect(await database.withTeam(a.team.id, ({ files }) => files.getUploaded(created.id))).toMatchObject({ pageId: keeper })
  })
})

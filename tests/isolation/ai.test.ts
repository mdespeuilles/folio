import { beforeAll, describe, expect, inject, it } from 'vitest'
import { createDatabase } from '../../packages/db/src/index.ts'
import { ApiClient } from '../support/client.ts'

// The test stack answers with a fake Anthropic API (tests/support/fake-anthropic.ts): never the real one.
const baseUrl = inject('baseUrl')
let a: ApiClient
let b: ApiClient

beforeAll(async () => {
  a = await ApiClient.register(baseUrl, 'alice')
  b = await ApiClient.register(baseUrl, 'bob')
})

const complete = (client: ApiClient, body: object, team = client) => client.request('POST', team.api('/ai/complete'), body)

describe('built-in AI', () => {
  it('is offered when the server has a key, without revealing it', async () => {
    const { status, data } = await a.request('GET', a.api('/ai'))
    expect([status, data]).toEqual([200, { enabled: true }])
  })

  it('streams the answer as plain text', async () => {
    const { status, data, headers } = await complete(a, { action: 'write', instruction: 'un plan de réunion' })
    expect(status).toBe(200)
    expect(headers.get('content-type')).toMatch(/^text\/plain/)
    expect(data).toBe('## Proposition de l\'IA\n\nTexte écrit pour : **un plan de réunion**.')
  })

  it('sends the task, the page and the selection, each in its place', async () => {
    const { data } = await complete(a, {
      action: 'translate', language: 'allemand', selection: 'Bonjour **tout le monde**',
      page: { title: 'Notes "ECHO_PROMPT"', markdown: '# Notes\n\nBonjour **tout le monde**' },
    })
    expect(data).toContain('Task: Translate the selected text into the requested language.')
    expect(data).toContain('Language: allemand')
    expect(data).toContain('<page title="Notes \'ECHO_PROMPT\'">\n# Notes')
    expect(data).toContain('<selection>\nBonjour **tout le monde**\n</selection>')
    expect(data).not.toContain('<instruction>')
  })

  it('refuses incomplete requests', async () => {
    for (const body of [
      { action: 'write' }, { action: 'write', instruction: '   ' }, { action: 'custom', selection: 'texte' },
      { action: 'improve' }, { action: 'improve', selection: '  ' }, { action: 'delete', selection: 'texte' },
      { action: 'write', instruction: 'x'.repeat(4001) },
    ]) {
      const { status, data } = await complete(a, body)
      expect([status, data.data.code]).toEqual([422, 'invalid_input'])
    }
  })

  it('a refused request is an error, not an empty answer', async () => {
    const { status, data } = await complete(a, { action: 'write', instruction: 'FAIL_EARLY' })
    expect([status, data.data.code]).toEqual([502, 'ai_failed'])
  })

  it('an answer cut short ends the stream with an error', async () => {
    const response = await a.raw('POST', a.api('/ai/complete'), { action: 'write', instruction: 'FAIL_LATE' })
    expect(response.status).toBe(200)
    await expect(response.text()).rejects.toThrow()
  })

  it('another team gets the same 404, and nothing reaches the model', async () => {
    expect((await a.request('GET', b.api('/ai'))).status).toBe(404)
    expect((await complete(a, { action: 'write', instruction: 'x' }, b)).status).toBe(404)
    expect((await new ApiClient(baseUrl).request('POST', a.api('/ai/complete'), { action: 'write', instruction: 'x' })).status).toBe(401)
  })

  it('a checkpoint keeps the page in the history before an AI text is accepted', async () => {
    const page = (await a.request('POST', a.api('/pages'), { title: 'Brouillon' })).data.id as string
    const token = (await a.request('POST', a.api('/tokens'), { name: 'Test', write: true })).data.token as string
    await fetch(`${baseUrl}/mcp`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'authorization': `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'insert_blocks', arguments: { page_id: page, markdown: 'Mon texte' } } }),
    })
    const list = async () => (await a.request('GET', a.api(`/pages/${page}/versions`))).data as { kind: string, authors: unknown[] }[]
    const count = (await list()).length
    // Nothing changed since the MCP wrote: its version already holds the page.
    expect((await a.request('POST', a.api(`/pages/${page}/versions/checkpoint`))).status).toBe(200)
    expect(await list()).toHaveLength(count)
    // The last version differs from the page: the checkpoint keeps the page.
    const database = createDatabase(inject('databaseUrl'))
    await database.withTeam(a.team.id, ({ versions }) => versions.add(page, { contentJson: { type: 'doc', content: [] }, kind: 'auto', authors: [] }))
    await database.close()
    expect((await a.request('POST', a.api(`/pages/${page}/versions/checkpoint`))).status).toBe(200)
    const after = await list()
    expect(after).toHaveLength(count + 2)
    expect(after[0]).toMatchObject({ kind: 'before' })
    expect((await b.request('POST', b.api(`/pages/${page}/versions/checkpoint`))).status).toBe(404)
    expect((await b.request('POST', a.api(`/pages/${page}/versions/checkpoint`))).status).toBe(404)
  })
})

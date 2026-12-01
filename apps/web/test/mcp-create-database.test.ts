import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { contentFromJson } from '@folio/editor'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as Y from 'yjs'

const pageId = crypto.randomUUID()
type Tool = (input: object) => Promise<CallToolResult>

/** The tool, with a collab server that stops answering once the block was sent. */
async function tool(options: { rows?: unknown[], fails: boolean, between?: (doc: Y.Doc) => void }) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, contentFromJson({ type: 'doc', content: [{ type: 'paragraph', attrs: { id: crypto.randomUUID() }, content: [{ type: 'text', text: 'un' }] }] }).ydoc)
  const databases = { create: vi.fn(async () => { options.between?.(doc) }), get: vi.fn(async () => ({ rows: options.rows ?? [] })), remove: vi.fn() }
  vi.stubGlobal('withLiveDocument', async (_ctx: unknown, _id: string, run: (live: object) => Promise<unknown>) => {
    const result = await run({ doc, notify: () => {} })
    if (options.fails) throw Object.assign(new Error('collab'), { statusCode: 503 })
    return result
  })
  const { registerDatabaseTools } = await import('../server/mcp/databases.ts')
  const tools = new Map<string, Tool>()
  const ctx = { userId: 'u', team: { slug: 't' }, canWrite: true, origin: 'https://folio.test', withTeam: (fn: (scope: object) => unknown) => fn({ databases, pages: { getLive: async () => ({}) } }) }
  registerDatabaseTools({ registerTool: (name: string, _config: object, run: Tool) => { tools.set(name, run) } } as never, ctx as never)
  const result = await tools.get('create_database')!({ page_id: pageId, title: 'Base', fields: [{ name: 'Nom', type: 'text' }] })
  return { databases, doc, result, text: (result.content[0] as { text: string }).text }
}

beforeEach(() => {
  vi.stubGlobal('PAGE_ICON_NAMES', ['rocket'])
  vi.stubGlobal('PAGE_COLOR_NAMES', ['blue'])
  vi.stubGlobal('useDatabase', () => ({ accounts: { getUser: async () => ({ locale: 'en' }) } }))
})
afterEach(() => { vi.unstubAllGlobals() })

it('names the view in the language of the person', async () => {
  const { databases, text } = await tool({ fails: false })
  expect(databases.create).toHaveBeenCalledWith(expect.objectContaining({ views: [expect.objectContaining({ name: 'Table' })] }))
  expect(databases.remove).not.toHaveBeenCalled()
  expect(JSON.parse(text).block_id).toMatch(/^[0-9a-f-]{36}$/)
})
it('takes the database back when the block could not be placed', async () => {
  const { databases, result, text } = await tool({ fails: true })
  expect([result.isError, text.includes('cannot be reached')]).toEqual([true, true])
  expect(databases.remove).toHaveBeenCalledTimes(1)
})
it('keeps a database someone already wrote in', async () => {
  const { databases, result } = await tool({ fails: true, rows: [{}] })
  expect(result.isError).toBe(true)
  expect(databases.remove).not.toHaveBeenCalled()
})
it('keeps what was typed while the database was being created', async () => {
  const { doc } = await tool({ fails: false, between: (live) => { ((live.getXmlFragment('default').get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(2, ' tapé') } })
  expect(doc.getXmlFragment('default').toString()).toMatch(/un tapé[\s\S]*<database/)
})

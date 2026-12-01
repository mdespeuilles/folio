import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { DatabaseContent } from '@folio/db'
import { type CellValue, type Field, FILTER_OPERATORS, type Filter, type FilterOperator, LIMITS, normalizeValue, OPERATORS, OPTION_COLORS, parseNumber, queryRows, type Row, type Sort } from '@folio/db/model'
import { z } from 'zod'
import { databaseUrl, type McpContext, pageUrl, ToolError } from './context.ts'
import { answer } from './tools.ts'

const id = z.uuid().describe('Id given by another tool')
const scalar = z.union([z.string().max(LIMITS.text), z.number(), z.boolean(), z.null()])
const value = z.union([scalar, z.array(z.string().max(300)).max(LIMITS.relations)])
const MAX_ROWS = 100

type PageRef = { id: string, title: string }

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function fieldOf(fields: Field[], key: string): Field {
  const byId = fields.find(field => field.id === key)
  if (byId) return byId
  const named = fields.filter(field => sameName(field.name, key))
  if (named.length === 1) return named[0]!
  throw new ToolError(named.length ? `Several fields are called “${key}”: use the field id.` : `No field called “${key}”. Fields: ${fields.map(field => field.name).join(', ')}.`)
}

function pageOf(pages: PageRef[], key: string): string {
  if (pages.some(page => page.id === key)) return key
  const named = pages.filter(page => sameName(page.title, key))
  if (named.length === 1) return named[0]!.id
  throw new ToolError(named.length ? `Several pages are called “${key}”: use the page id.` : `No page “${key}”: use search_pages to find its id.`)
}

/** Reads what a program wrote: options by name, pages by title or id, numbers as text. New option names are collected. */
function readValue(field: Field, input: unknown, pages: PageRef[], created: Map<string, string> | null): CellValue | null {
  if (input === null || input === '') return null
  const list = (Array.isArray(input) ? input : [input]).map(String)
  const option = (key: string): string => {
    const known = field.options?.find(item => item.id === key || sameName(item.name, key))
    if (known) return known.id
    if (!created) throw new ToolError(`“${key}” is not an option of “${field.name}”. Options: ${field.options?.map(item => item.name).join(', ') || 'none'}. Set create_options to add it.`)
    const name = key.trim().slice(0, LIMITS.name)
    const existing = [...created].find(([, other]) => sameName(other, name))?.[0]
    if (existing) return existing
    const added = crypto.randomUUID()
    created.set(added, name)
    return added
  }
  let read: unknown = input
  if (field.type === 'select') {
    if (list.length > 1) throw new ToolError(`“${field.name}” takes one option.`)
    return option(list[0]!)
  }
  if (field.type === 'multiSelect') return list.length ? [...new Set(list.map(option))] : null
  if (field.type === 'relation') read = list.map(key => pageOf(pages, key))
  else if ((field.type === 'number' || field.type === 'currency') && typeof input === 'string') read = parseNumber(input) ?? input
  else if (field.type === 'text') read = list.join(', ')
  else if (field.type === 'checkbox' && typeof input === 'string') read = /^(?:true|yes|1|oui)$/i.test(input)
  const stored = normalizeValue(field, read)
  if (stored === undefined) throw new ToolError(`${JSON.stringify(input)} is not a valid ${field.type} for “${field.name}”${field.type === 'date' ? ' (use YYYY-MM-DD)' : ''}.`)
  return stored
}

function showValue(field: Field, stored: CellValue | undefined, pages: Map<string, string>): unknown {
  if (stored === undefined) return field.type === 'checkbox' ? false : field.type === 'multiSelect' || field.type === 'relation' ? [] : null
  const name = (key: string) => field.options?.find(option => option.id === key)?.name ?? null
  if (field.type === 'select') return name(stored as string)
  if (field.type === 'multiSelect') return (stored as string[]).map(name).filter(item => item !== null)
  if (field.type === 'relation') return (stored as string[]).filter(key => pages.has(key)).map(key => ({ id: key, title: pages.get(key) }))
  return stored
}
const showRow = (fields: Field[], row: Row, pages: Map<string, string>) => ({
  id: row.id, values: Object.fromEntries(fields.map(field => [fields.filter(other => sameName(other.name, field.name)).length > 1 ? field.id : field.name || field.id, showValue(field, row.values[field.id], pages)])),
})
const showField = ({ id: fieldId, name, type, options, currency }: Field) => ({ id: fieldId, name, type, ...(options ? { options: options.map(option => option.name) } : {}), ...(currency ? { currency } : {}) })

export function registerDatabaseTools(server: McpServer, ctx: McpContext) {
  const load = (databaseId: string) => ctx.withTeam(async ({ databases, pages }) => {
    const database = await databases.get(databaseId)
    const list = await pages.list()
    return { database, pages: list.map(page => ({ id: page.id, title: page.title })), titles: new Map(list.map(page => [page.id, page.title])) }
  })

  server.registerTool('list_databases', {
    title: 'List databases',
    description: 'Databases of the team, with their fields and views.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, answer(async () => ctx.withTeam(async ({ databases }) => {
    const list = await databases.list()
    const full: DatabaseContent[] = []
    for (const item of list) full.push(await databases.get(item.id))
    return { databases: full.map(item => ({ id: item.id, title: item.title, url: databaseUrl(ctx, item.id), page_id: item.pageId, page_url: pageUrl(ctx, item.pageId), rows: item.rows.length, fields: item.fields.map(showField), views: item.views.map(view => ({ id: view.id, name: view.name, type: view.type })) })) }
  })))

  server.registerTool('query_database', {
    title: 'Query a database',
    description: 'Rows of a database, filtered and sorted. Fields are given by name or id; options by name; dates as YYYY-MM-DD. Set view to start from the filter and sorts of a view.',
    inputSchema: {
      database_id: id,
      view: z.string().max(100).optional().describe('Name or id of a view'),
      filter: z.object({
        match: z.enum(['all', 'any']).default('all'),
        conditions: z.array(z.object({ field: z.string(), operator: z.enum(FILTER_OPERATORS), value: value.optional() })).max(LIMITS.conditions),
      }).optional(),
      sorts: z.array(z.object({ field: z.string(), direction: z.enum(['asc', 'desc']).default('asc') })).max(LIMITS.sorts).optional(),
      search: z.string().max(200).optional(),
      limit: z.int().min(1).max(MAX_ROWS).default(50),
      offset: z.int().min(0).default(0),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, answer(async (input) => {
    const { database, pages, titles } = await load(input.database_id)
    const { fields } = database
    const view = input.view ? database.views.find(item => item.id === input.view || sameName(item.name, input.view!)) : undefined
    if (input.view && !view) throw new ToolError(`No view “${input.view}”. Views: ${database.views.map(item => item.name).join(', ')}.`)
    const labels = { pageTitle: (key: string) => titles.get(key) }
    const filter: Filter | undefined = input.filter && {
      match: input.filter.match,
      conditions: input.filter.conditions.map((condition) => {
        const field = fieldOf(fields, condition.field)
        const operator: FilterOperator = condition.operator
        if (!OPERATORS[field.type].includes(operator)) throw new ToolError(`“${field.name}” (${field.type}) accepts: ${OPERATORS[field.type].join(', ')}.`)
        const given = condition.value ?? null
        // A part of a word is enough to search a text or an address.
        const read = field.type === 'text' || field.type === 'url' ? given === null ? null : String(given) : field.type === 'checkbox' ? given === true || given === 'true' : readValue(field, given, pages, null)
        return { id: field.id, fieldId: field.id, operator, value: read }
      }),
    }
    const sorts: Sort[] | undefined = input.sorts?.map(sort => ({ fieldId: fieldOf(fields, sort.field).id, direction: sort.direction }))
    let rows = view ? queryRows(fields, database.rows, { filter: view.filter, sorts: view.sorts }, labels) : database.rows
    rows = queryRows(fields, rows, { filter, sorts, search: input.search }, labels)
    return {
      database: { id: database.id, title: database.title, url: databaseUrl(ctx, database.id) },
      fields: fields.map(showField),
      total: rows.length,
      rows: rows.slice(input.offset, input.offset + input.limit).map(row => showRow(fields, row, titles)),
      next_offset: input.offset + input.limit < rows.length ? input.offset + input.limit : null,
    }
  }))

  if (!ctx.canWrite) return

  server.registerTool('upsert_rows', {
    title: 'Add or change rows',
    description: 'Adds rows (without id) or changes some of their values (with the id of the row). Values are given by field name or id: options by name, dates as YYYY-MM-DD, related pages by id or exact title, null to empty. Fields that are not given do not change. All rows are written, or none.',
    inputSchema: {
      database_id: id,
      rows: z.array(z.object({ id: id.optional(), values: z.record(z.string(), value) })).min(1).max(MAX_ROWS),
      create_options: z.boolean().default(false).describe('Add the options that do not exist yet'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, answer(async (input) => {
    const result = await ctx.withTeam(async ({ databases, pages }) => {
      const database = await databases.get(input.database_id)
      const list = (await pages.list()).map(page => ({ id: page.id, title: page.title }))
      const known = new Set(database.rows.map(row => row.id))
      const unknown = input.rows.find(row => row.id && !known.has(row.id))
      if (unknown) throw new ToolError(`No row ${unknown.id} in this database.`)
      const created = new Map<string, Map<string, string>>()
      const prepared = input.rows.map(row => ({
        id: row.id,
        values: Object.fromEntries(Object.entries(row.values).map(([key, given]) => {
          const field = fieldOf(database.fields, key)
          if (input.create_options && !created.has(field.id)) created.set(field.id, new Map())
          return [field.id, readValue(field, given, list, created.get(field.id) ?? null)]
        })),
      }))
      for (const [fieldId, added] of created) {
        const field = database.fields.find(item => item.id === fieldId)!
        if (!added.size) continue
        const options = field.options ?? []
        await databases.putField(database.id, { ...field, options: [...options, ...[...added].map(([optionId, name], i) => ({ id: optionId, name, color: OPTION_COLORS[(options.length + i) % OPTION_COLORS.length]! }))] })
      }
      const written: string[] = []
      for (const row of prepared) {
        written.push(row.id
          ? (await databases.updateRow(database.id, row.id, row.values)).id
          : (await databases.insertRow(database.id, { id: crypto.randomUUID(), values: row.values })).id)
      }
      const after = await databases.get(database.id)
      const titles = new Map(list.map(page => [page.id, page.title]))
      return { pageId: database.pageId, rows: after.rows.filter(row => written.includes(row.id)).map(row => showRow(after.fields, row, titles)) }
    })
    // Open tabs are told; they would otherwise see it at the next focus.
    await withLiveDocument(ctx, result.pageId, ({ notify }) => notify(`database-changed:${input.database_id}`)).catch(() => {})
    return { rows: result.rows }
  }))
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { DatabaseContent, FileInfo } from '@folio/db'
import { deriveContent, insertNodes, type Place, writeDocument } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'
import { type CellValue, CURRENCIES, type Field, FIELD_TYPES, type FieldOption, FILTER_OPERATORS, type Filter, type FilterOperator, isFileField, isUuid, keepsValue, LIMITS, type Lookup, newView, normalizeValue, OPERATORS, OPTION_COLORS, parseNumber, queryRows, type Row, type RowLink, type Sort } from '@folio/db/model'
import { z } from 'zod'
import en from '../../i18n/locales/en.json'
import fr from '../../i18n/locales/fr.json'
import { databaseUrl, type McpContext, pageUrl, ToolError } from './context.ts'
import { uploadedFile } from './files.ts'
import { answer } from './tools.ts'

const id = z.uuid().describe('Id given by another tool')
const scalar = z.union([z.string().max(LIMITS.text), z.number(), z.boolean(), z.null()])
const value = z.union([scalar, z.array(z.string().max(300)).max(LIMITS.rowRelations)])
const MAX_ROWS = 100

const name = z.string().trim().min(1).max(LIMITS.name)
const optionNames = z.array(name).max(LIMITS.options)
const lookup = z.object({
  relation_field: name.describe('Name or id of a rowRelation field in this database'),
  source_field_id: id.describe('Id of the field in the linked database'),
}).describe('Only for lookup fields')
const newField = z.object({
  name,
  type: z.enum(FIELD_TYPES),
  options: optionNames.optional().describe('Names of the options (select and multiSelect)'),
  currency: z.enum(CURRENCIES).optional().describe('Only for currency, EUR by default'),
  multiline: z.boolean().optional().describe('Only for text: shown on several lines'),
  target_database_id: id.optional().describe('Required for rowRelation: id of the other database'),
  lookup: lookup.optional(),
})
const changedField = z.object({
  field: z.string().max(100).describe('Name or id of the field'),
  name: name.optional().describe('New name'),
  type: z.enum(FIELD_TYPES).optional().describe('New type'),
  add_options: optionNames.optional().describe('Options to add to those of the field'),
  currency: z.enum(CURRENCIES).optional(),
  multiline: z.boolean().optional().describe('Only for text'),
  target_database_id: id.optional().describe('Required when changing the type to rowRelation'),
  lookup: lookup.optional(),
})
const plain = (text: string) => text.replaceAll('\u0000', '')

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
  if (field.type !== 'rowRelation' && list.length > LIMITS.relations) throw new ToolError(`Too many values for “${field.name}”.`)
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
  if (isFileField(field)) {
    if (!list.every(isUuid)) throw new ToolError(`“${field.name}” takes ids of files: send them with create_upload, or add_file with in_page false, on the page of the database.`)
    read = list
  }
  else if (field.type === 'relation') read = list.map(key => pageOf(pages, key))
  else if (field.type === 'rowRelation') {
    if (!list.every(isUuid)) throw new ToolError(`“${field.name}” takes ids of rows in database ${field.targetDatabaseId}.`)
    read = list
  }
  else if ((field.type === 'number' || field.type === 'currency') && typeof input === 'string') read = parseNumber(input) ?? input
  else if (field.type === 'text') read = list.join(', ')
  else if (field.type === 'checkbox' && typeof input === 'string') read = /^(?:true|yes|1|oui)$/i.test(input)
  const stored = normalizeValue(field, read)
  if (stored === undefined) throw new ToolError(`${JSON.stringify(input)} is not a valid ${field.type} for “${field.name}”${field.type === 'date' ? ' (use YYYY-MM-DD)' : ''}.`)
  return stored
}

function showValue(field: Field, stored: CellValue | undefined, pages: Map<string, string>, files: Map<string, FileInfo>, rows: Map<string, RowLink>): unknown {
  if (stored === undefined) return field.type === 'checkbox' ? false : field.type === 'multiSelect' || field.type === 'relation' || field.type === 'rowRelation' || isFileField(field) ? [] : null
  const name = (key: string) => field.options?.find(option => option.id === key)?.name ?? null
  if (field.type === 'select') return name(stored as string)
  if (field.type === 'multiSelect') return (stored as string[]).map(name).filter(item => item !== null)
  if (field.type === 'relation') return (stored as string[]).filter(key => pages.has(key)).map(key => ({ id: key, title: pages.get(key) }))
  if (field.type === 'rowRelation') return (stored as string[]).flatMap(key => rows.get(key) ?? []).map(row => ({ id: row.id, database_id: row.databaseId, title: row.title }))
  if (isFileField(field)) return (stored as string[]).flatMap(key => files.get(key) ?? []).map(file => ({ file_id: file.id, name: file.filename, mime: file.mime, size: file.size }))
  return stored
}
const showRows = (database: DatabaseContent, pages: Map<string, string>) => {
  const { fields, linkedRows, lookupSources } = database
  const files = new Map(database.files.map(file => [file.id, file]))
  const rows = new Map(linkedRows.map(row => [row.id, row]))
  const keys = fields.map(field => fields.filter(other => sameName(other.name, field.name)).length > 1 ? field.id : field.name || field.id)
  return (row: Row) => ({ id: row.id, values: Object.fromEntries(fields.map((field, index) => {
    const show = (column: Field, value: CellValue | undefined) => showValue(column, value, pages, files, rows)
    if (field.type !== 'lookup') return [keys[index], show(field, row.values[field.id])]
    const source = lookupSources[field.id]
    return [keys[index], source ? (row.lookups?.[field.id] ?? []).map(value => show(source.field, value)) : []]
  })) })
}
/** Known names are kept as they are, the others are added. */
function withOptions(options: FieldOption[], names: string[]): FieldOption[] {
  const out = [...options]
  for (const given of names.map(plain)) {
    if (!out.some(option => sameName(option.name, given))) out.push({ id: crypto.randomUUID(), name: given, color: OPTION_COLORS[out.length % OPTION_COLORS.length]! })
  }
  if (out.length > LIMITS.options) throw new ToolError(`A field takes ${LIMITS.options} options at most.`)
  return out
}
/** Nothing that was asked is silently left out. */
function buildField(id: string, title: string, type: Field['type'], config: Pick<Field, 'options' | 'currency' | 'multiline' | 'targetDatabaseId' | 'lookup'>): Field {
  const { options, currency, multiline, targetDatabaseId, lookup } = config
  const selecting = type === 'select' || type === 'multiSelect'
  if (options && !selecting) throw new ToolError(`“${title}” (${type}) takes no options.`)
  if (currency && type !== 'currency') throw new ToolError(`“${title}” (${type}) takes no currency.`)
  if (multiline && type !== 'text') throw new ToolError(`Only a text is shown on several lines, not “${title}” (${type}).`)
  if (type === 'rowRelation' && !targetDatabaseId) throw new ToolError(`Give target_database_id for “${title}”.`)
  if (type !== 'rowRelation' && targetDatabaseId) throw new ToolError(`target_database_id is only for rowRelation fields.`)
  if (type === 'lookup' && !lookup) throw new ToolError(`Give lookup.relation_field and lookup.source_field_id for “${title}”.`)
  if (type !== 'lookup' && lookup) throw new ToolError('lookup is only for lookup fields.')
  return { id, name: plain(title), type, ...(selecting ? { options: options ?? [] } : {}), ...(currency ? { currency } : {}), ...(multiline ? { multiline } : {}), ...(targetDatabaseId ? { targetDatabaseId } : {}), ...(lookup ? { lookup } : {}) }
}
/** Fields are addressed by name: two of them never get the same one from here. */
function checkNames(names: string[], all: string[]) {
  for (const given of names) if (!plain(given).trim() || all.filter(other => sameName(other, given)).length > 1) throw new ToolError(`Each field needs its own name: “${given}”.`)
}
const lookupInput = (input: z.infer<typeof lookup>): Lookup => ({ relationFieldId: input.relation_field, sourceFieldId: input.source_field_id })
const resolveLookup = (field: Field, fields: Field[]): Field => field.lookup
  ? { ...field, lookup: { ...field.lookup, relationFieldId: fieldOf(fields, field.lookup.relationFieldId).id } }
  : field
const createField = (input: z.infer<typeof newField>) => buildField(crypto.randomUUID(), input.name, input.type, {
  options: input.options && withOptions([], input.options), currency: input.currency, multiline: input.multiline,
  targetDatabaseId: input.target_database_id, lookup: input.lookup && lookupInput(input.lookup),
})

const showField = ({ id: fieldId, name, type, options, currency, multiline, targetDatabaseId, lookup }: Field) => ({
  id: fieldId, name, type, ...(options ? { options: options.map(option => option.name) } : {}), ...(currency ? { currency } : {}),
  ...(multiline ? { multiline } : {}), ...(targetDatabaseId ? { target_database_id: targetDatabaseId } : {}),
  ...(lookup ? { lookup: { relation_field: lookup.relationFieldId, source_field_id: lookup.sourceFieldId } } : {}),
})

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
    for (const item of list) full.push(await databases.get(item.id, false))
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
    const rowTitles = new Map(database.linkedRows.map(row => [row.id, row.title]))
    const fileNames = new Map(database.files.map(file => [file.id, file.filename]))
    const labels = {
      pageTitle: (key: string) => titles.get(key), rowTitle: (key: string) => rowTitles.get(key), fileName: (key: string) => fileNames.get(key),
      lookupField: (key: string) => database.lookupSources[key]?.field,
    }
    const filter: Filter | undefined = input.filter && {
      match: input.filter.match,
      conditions: input.filter.conditions.map((condition) => {
        const field = fieldOf(fields, condition.field)
        const operator: FilterOperator = condition.operator
        if (!OPERATORS[field.type].includes(operator)) throw new ToolError(`“${field.name}” (${field.type}) accepts: ${OPERATORS[field.type].join(', ')}.`)
        const given = condition.value ?? null
        // A part of a word is enough to search a text or an address.
        const read = field.type === 'text' || field.type === 'url' || field.type === 'lookup' ? given === null ? null : String(given) : field.type === 'checkbox' ? given === true || given === 'true' : readValue(field, given, pages, null)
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
      rows: rows.slice(input.offset, input.offset + input.limit).map(showRows(database, titles)),
      next_offset: input.offset + input.limit < rows.length ? input.offset + input.limit : null,
    }
  }))

  if (!ctx.canWrite) return

  server.registerTool('upsert_rows', {
    title: 'Add or change rows',
    description: 'Adds rows (without id) or changes some of their values (with the id of the row). Values are given by field name or id: options by name, dates as YYYY-MM-DD, related pages by id or exact title, related rows by id from the target database, files and images by file_id (create_upload, or add_file with in_page false, on the page of the database; the list replaces the previous one), null to empty. Fields that are not given do not change. All rows are written, or none.',
    inputSchema: {
      database_id: id,
      rows: z.array(z.object({ id: id.optional(), values: z.record(z.string(), value) })).min(1).max(MAX_ROWS),
      create_options: z.boolean().default(false).describe('Add the options that do not exist yet'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, answer(async (input) => {
    // Uploads sent with create_upload are confirmed first: the rows only take files that are there.
    const before = await ctx.withTeam(({ databases }) => databases.get(input.database_id))
    const fileIds = new Set(input.rows.flatMap(row => Object.entries(row.values).flatMap(([key, given]) => {
      const field = before.fields.find(item => item.id === key) ?? before.fields.find(item => sameName(item.name, key))
      return field && isFileField(field) && given !== null ? [given].flat().map(String).filter(isUuid) : []
    })))
    for (const fileId of fileIds) {
      const file = await uploadedFile(ctx, fileId).catch(() => { throw new ToolError(`No file ${fileId} in this team, or its upload is not complete.`) })
      if (file.pageId !== before.pageId) throw new ToolError(`The file ${fileId} was stored on another page: store it on the page of the database (${before.pageId}).`)
    }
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
          if (field.type === 'lookup') throw new ToolError(`“${field.name}” is read-only. Change the relation or the value in the linked database.`)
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
      const written = new Set<string>()
      for (const row of prepared) {
        written.add(row.id
          ? (await databases.updateRow(database.id, row.id, row.values)).id
          : (await databases.insertRow(database.id, { id: crypto.randomUUID(), values: row.values })).id)
      }
      const after = await databases.get(database.id)
      const titles = new Map(list.map(page => [page.id, page.title]))
      return { pageId: database.pageId, rows: after.rows.filter(row => written.has(row.id)).map(showRows(after, titles)) }
    })
    // Open tabs are told; they would otherwise see it at the next focus.
    await withLiveDocument(ctx, result.pageId, ({ notify }) => notify(`database-changed:${input.database_id}`)).catch(() => {})
    return { rows: result.rows }
  }))

  server.registerTool('create_database', {
    title: 'Create a database',
    description: 'Creates a database in a page, with its fields and a table view, and shows it there as a block: after or before a block, or at the start or the end of the page (default: the end). The first field is the title of the rows: always a text. Add the rows with upsert_rows.',
    inputSchema: {
      page_id: id,
      title: z.string().max(300),
      fields: z.array(newField).min(1).max(LIMITS.fields),
      icon: z.enum(PAGE_ICON_NAMES).optional(),
      color: z.enum(PAGE_COLOR_NAMES).optional(),
      after_block_id: id.optional(), before_block_id: id.optional(), position: z.enum(['start', 'end']).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, answer(async ({ page_id: pageId, title: givenTitle, fields: given, icon, color, after_block_id: after, before_block_id: before, position }) => {
    if ([after, before, position].filter(Boolean).length > 1) throw new ToolError('Give only one of after_block_id, before_block_id and position.')
    if (given[0]!.type !== 'text') throw new ToolError('The first field is the title of the rows: it must be a text.')
    const names = given.map(field => field.name)
    checkNames(names, names)
    const place: Place = after ? { after } : before ? { before } : position ?? 'end'
    const title = plain(givenTitle)
    const databaseId = crypto.randomUUID()
    const block = { type: 'database', attrs: { databaseId, label: title || null } }
    const definitions = given.map(createField)
    const fields = definitions.map(field => resolveLookup(field, definitions))
    await ctx.withTeam(({ pages }) => pages.getLive(pageId))
    const locale = (await useDatabase().accounts.getUser(ctx.userId))?.locale
    const view = newView(crypto.randomUUID(), (locale === 'en' ? en : fr).database.views.table, 'table')

    // The database and the document are not saved together: the database comes first, so that open tabs find it, and goes if the block cannot be placed.
    let created = false
    try {
      return await withLiveDocument(ctx, pageId, async ({ doc }) => {
        const insert = () => insertNodes(deriveContent(doc).contentJson as JSONContent, place, [block])
        insert()
        await ctx.withTeam(({ databases }) => databases.create({ id: databaseId, pageId, title, icon, color, fields, views: [view] }))
        created = true
        // Computed again: the page may have changed meanwhile.
        const { doc: next, ids } = insert()
        writeDocument(doc, next)
        return { id: databaseId, title, url: databaseUrl(ctx, databaseId), page_id: pageId, block_id: ids.at(-1), fields: fields.map(showField), views: [{ id: view.id, name: view.name, type: view.type }] }
      }, 'mcp')
    }
    catch (error) {
      if (created) {
        await ctx.withTeam(async ({ databases }) => {
          // Someone may already have written in it: the block did reach the page.
          if (!(await databases.get(databaseId)).rows.length) await databases.remove(databaseId)
        }).catch(cause => console.error('[mcp] a database without its block was left', databaseId, cause))
      }
      throw error
    }
  }))

  server.registerTool('update_database', {
    title: 'Change a database',
    description: 'Renames a database, adds fields, or changes fields (name, type, currency, more options). Nothing is deleted: a change of type that would lose values is refused, and fields, options and databases are removed by people, in Folio. All changes are made, or none.',
    inputSchema: {
      database_id: id,
      title: z.string().max(300).optional(),
      add_fields: z.array(newField).min(1).max(LIMITS.fields).optional(),
      update_fields: z.array(changedField).min(1).max(LIMITS.fields).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, answer(async ({ database_id: databaseId, title, add_fields: added = [], update_fields: changed = [] }) => {
    if (title === undefined && !added.length && !changed.length) throw new ToolError('Give a title, add_fields or update_fields.')
    const result = await ctx.withTeam(async ({ databases }) => {
      // Also takes the lock: nobody changes the fields between this reading and the writing.
      await databases.update(databaseId, title === undefined ? {} : { title: plain(title) })
      const database = await databases.get(databaseId)
      const targets = changed.map(change => ({ change, field: fieldOf(database.fields, change.field) }))
      if (new Set(targets.map(({ field }) => field.id)).size !== targets.length) throw new ToolError('Each field can only be changed once per call.')
      const renamed = (field: Field) => targets.find(target => target.field.id === field.id)?.change.name ?? field.name
      checkNames([...changed.flatMap(change => change.name ?? []), ...added.map(field => field.name)], [...database.fields.map(renamed), ...added.map(field => field.name)])

      for (const { change, field } of targets) {
        const type = change.type ?? field.type
        const selecting = (kind: Field['type']) => kind === 'select' || kind === 'multiSelect'
        if (field.id === database.fields[0]!.id && type !== 'text') throw new ToolError(`“${field.name}” is the title of the rows: it stays a text.`)
        if (change.multiline && field.id === database.fields[0]!.id) throw new ToolError(`“${field.name}” is the title of the rows: it stays on one line.`)
        if (selecting(field.type) && !selecting(type)) throw new ToolError(`“${field.name}” cannot become ${type}: its options would be deleted.`)
        if (type !== field.type && database.views.some(view => view.filter.conditions.some(condition => condition.fieldId === field.id))) throw new ToolError(`A view filters on “${field.name}”: its type cannot be changed here.`)
        const options = change.add_options ? withOptions(selecting(type) ? field.options ?? [] : [], change.add_options) : selecting(type) ? field.options : undefined
        const currency = change.currency ?? (type === 'currency' ? field.currency : undefined)
        const multiline = change.multiline ?? (type === 'text' ? field.multiline : undefined)
        const target = change.target_database_id ?? (type === 'rowRelation' ? field.targetDatabaseId : undefined)
        const lookup = change.lookup ? lookupInput(change.lookup) : type === 'lookup' ? field.lookup : undefined
        const definition = buildField(field.id, change.name ?? field.name, type, { options, currency, multiline, targetDatabaseId: target, lookup })
        const next = resolveLookup(definition, database.fields.map(item => ({ ...item, name: renamed(item) })))
        await databases.putField(databaseId, type === 'relation' && field.rootPageId ? { ...next, rootPageId: field.rootPageId } : next)
        if (type === field.type) continue
        const after = await databases.get(databaseId)
        const stored = after.fields.find(item => item.id === field.id)!
        const values = new Map(after.rows.map(row => [row.id, row.values[field.id]]))
        const lost = database.rows.filter(row => !keepsValue(row.values[field.id], values.get(row.id), field, stored)).length
        if (lost) throw new ToolError(`Nothing was changed: “${field.name}” cannot become ${type} without losing the value of ${lost} row(s). Change these values first, or add a new field.`)
      }
      if (added.length) {
        const fields = (await databases.fields(databaseId)).slice()
        for (const input of added) {
          const field = resolveLookup(createField(input), fields)
          await databases.putField(databaseId, field)
          fields.push(field)
        }
      }
      return databases.get(databaseId)
    })
    await withLiveDocument(ctx, result.pageId, ({ notify }) => notify(`database-changed:${databaseId}`)).catch(() => {})
    return { id: result.id, title: result.title, url: databaseUrl(ctx, databaseId), fields: result.fields.map(showField) }
  }))
}

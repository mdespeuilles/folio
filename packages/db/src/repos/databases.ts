import { and, asc, eq, inArray, isNotNull, isNull, like, sql } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { ConflictError, InvalidError, NotFoundError } from '../errors.ts'
import { type CellValue, convertValue, type Field, isFileField, LIMITS, type LookupSource, normalizeValue, OPTION_COLORS, type Row, type RowLink, rowSearchText, type RowValues, sanitizeField, sanitizeView, type View } from '../model.ts'
import { databaseRows, databases, files, pages } from '../schema.ts'
import { toPrefixQuery } from './search.ts'

const summary = { id: databases.id, pageId: databases.pageId, title: databases.title, icon: databases.icon, color: databases.color }
export type DatabaseSummary = Pick<typeof databases.$inferSelect, keyof typeof summary>
/** A file that a file or image field shows. */
export interface FileInfo { id: string, filename: string, mime: string, size: number }
export interface DatabaseContent extends DatabaseSummary { fields: Field[], views: View[], readOnly: boolean, rows: Row[], files: FileInfo[], linkedRows: RowLink[], lookupSources: Record<string, LookupSource> }
export interface IncomingRowLink extends RowLink { databaseTitle: string }
/** `snippet` marks the matches between U+0001 and U+0002, as for pages. */
export interface RowResult { id: string, databaseId: string, databaseTitle: string, icon: string, color: string, title: string, snippet: string }
export interface NewDatabase { id: string, pageId: string, title: string, icon?: string, color?: string, fields: unknown[], views: unknown[] }

const rowColumns = { id: databaseRows.id, position: databaseRows.position, values: databaseRows.values }
const MIN_GAP = 1e-6

/**
 * A database shown by a live page outlives the page it was created on: it moves to that page.
 * Called when pages go to the trash or are purged.
 */
export async function handOverDatabases(tx: Tx, teamId: string, pageIds: string[]): Promise<void> {
  if (!pageIds.length) return
  const owned = await tx.select({ id: databases.id }).from(databases).where(and(eq(databases.teamId, teamId), inArray(databases.pageId, pageIds)))
  for (const { id } of owned) {
    const [heir] = await tx.select({ id: pages.id }).from(pages).where(and(
      eq(pages.teamId, teamId),
      isNull(pages.deletedAt),
      sql`${pages.id} not in ${pageIds}`,
      sql`${pages.contentJson}::text like ${`%${id}%`}`,
    )).limit(1)
    if (heir) await tx.update(databases).set({ pageId: heir.id }).where(and(eq(databases.teamId, teamId), eq(databases.id, id)))
  }
}

/** The page of a database, outside of `pageIds`, whose rows show this file: it inherits the file. */
export async function databaseShowingFile(tx: Tx, teamId: string, fileId: string, pageIds: string[] = []): Promise<string | null> {
  const [found] = await tx.select({ pageId: databases.pageId }).from(databaseRows)
    .innerJoin(databases, and(eq(databases.teamId, databaseRows.teamId), eq(databases.id, databaseRows.databaseId)))
    .where(and(
      eq(databaseRows.teamId, teamId),
      like(sql`${databaseRows.values}::text`, `%${fileId}%`),
      ...(pageIds.length ? [sql`${databases.pageId} not in ${pageIds}`] : []),
    )).limit(1)
  return found?.pageId ?? null
}

export function databasesRepo(tx: Tx, teamId: string) {
  const own = (id: string) => and(eq(databases.teamId, teamId), eq(databases.id, id))
  const rowsOf = (databaseId: string) => and(eq(databaseRows.teamId, teamId), eq(databaseRows.databaseId, databaseId))
  const ownRow = (databaseId: string, id: string) => and(rowsOf(databaseId), eq(databaseRows.id, id))
  const order = [asc(databaseRows.position), asc(databaseRows.createdAt), asc(databaseRows.id)] as const
  const touch = (id: string, patch: Partial<typeof databases.$inferInsert> = {}) => tx.update(databases).set({ ...patch, updatedAt: new Date() }).where(own(id))
  const liveRows = (includeValues = false) => tx.select({
    id: databaseRows.id,
    databaseId: databaseRows.databaseId,
    title: sql<string>`coalesce(${databaseRows.values}->>(${databases.fields}->0->>'id'), '')`,
    values: includeValues ? sql<RowValues>`${databaseRows.values}` : sql<RowValues>`'{}'::jsonb`,
  }).from(databaseRows)
    .innerJoin(databases, and(eq(databaseRows.teamId, databases.teamId), eq(databaseRows.databaseId, databases.id)))
    .innerJoin(pages, and(eq(databases.teamId, pages.teamId), eq(databases.pageId, pages.id), isNull(pages.deletedAt)))
  const uuidList = (ids: Iterable<string>) => sql`(select jsonb_array_elements_text(${JSON.stringify([...ids])}::jsonb)::uuid)`
  const matchingRows = (ids: Iterable<string>) => sql`${databaseRows.id} in ${uuidList(ids)}`

  const find = async (id: string) => {
    const [row] = await tx.select({ ...summary, fields: databases.fields, views: databases.views, deletedAt: pages.deletedAt }).from(databases)
      .innerJoin(pages, and(eq(pages.teamId, databases.teamId), eq(pages.id, databases.pageId)))
      .where(own(id))
    if (!row) throw new NotFoundError()
    return row
  }
  /** Structure is changed under a lock; cells only need it not to change meanwhile. */
  const writable = async (id: string, lock: 'update' | 'share') => {
    const [locked] = await tx.select({ id: databases.id }).from(databases).where(own(id)).for(lock)
    if (!locked) throw new NotFoundError()
    const database = await find(id)
    if (database.deletedAt) throw new ConflictError('database_trashed')
    return database
  }
  /** Values of known fields, in their stored form. Pages are checked against the team. */
  const checkedValues = async (fields: Field[], input: Record<string, unknown>): Promise<{ values: RowValues, cleared: string[] }> => {
    const values: RowValues = {}
    const cleared: string[] = []
    const linked = new Set<string>()
    const linkedRows = new Map<string, string>()
    const attached = new Set<string>()
    const images = new Set<string>()
    for (const [fieldId, raw] of Object.entries(input)) {
      const field = fields.find(item => item.id === fieldId)
      if (!field) continue // removed meanwhile by someone else
      const value = normalizeValue(field, raw)
      if (value === undefined) throw new InvalidError()
      if (value === null) { cleared.push(fieldId); continue }
      values[fieldId] = value
      if (field.type === 'relation') (value as string[]).forEach(id => linked.add(id))
      if (field.type === 'rowRelation') {
        for (const id of value as string[]) {
          if (linkedRows.has(id) && linkedRows.get(id) !== field.targetDatabaseId) throw new NotFoundError()
          linkedRows.set(id, field.targetDatabaseId!)
        }
      }
      if (isFileField(field)) (value as string[]).forEach(id => (field.type === 'image' ? images : attached).add(id))
    }
    // Files of the team, uploaded; an image field only takes images.
    const wanted = [...new Set([...attached, ...images])]
    if (wanted.length) {
      const found = await tx.select({ id: files.id, mime: files.mime }).from(files).where(and(eq(files.teamId, teamId), inArray(files.id, wanted), isNotNull(files.uploadedAt)))
      if (found.length !== wanted.length) throw new NotFoundError()
      if (found.some(file => images.has(file.id) && !file.mime.startsWith('image/'))) throw new InvalidError()
    }
    if (linked.size) {
      const found = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.teamId, teamId), inArray(pages.id, [...linked])))
      if (found.length !== linked.size) throw new NotFoundError()
    }
    if (linkedRows.size) {
      const found = await liveRows().where(and(eq(databaseRows.teamId, teamId), matchingRows(linkedRows.keys())))
      if (found.length !== linkedRows.size || found.some(row => row.databaseId !== linkedRows.get(row.id))) throw new NotFoundError()
    }
    return { values, cleared }
  }
  const checkTarget = async (id: string, field: Field) => {
    if (field.type === 'rowRelation') {
      if (field.targetDatabaseId === id) throw new InvalidError()
      if ((await find(field.targetDatabaseId!)).deletedAt) throw new NotFoundError()
    }
    if (!field.rootPageId) return
    const [page] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, field.rootPageId)))
    if (!page) throw new NotFoundError()
  }
  const lookupTarget = (fields: Field[], field: Field) =>
    fields.find(item => item.id === field.lookup?.relationFieldId && item.type === 'rowRelation')?.targetDatabaseId
  const checkLookup = async (fields: Field[], field: Field) => {
    if (!field.lookup) return
    const target = lookupTarget(fields, field)
    if (!target) throw new InvalidError()
    const source = await find(target)
    if (source.deletedAt || !source.fields.some(item => item.id === field.lookup!.sourceFieldId && item.type !== 'lookup')) throw new NotFoundError()
  }
  const resolveLookups = async (fields: Field[]): Promise<Record<string, LookupSource>> => {
    const configured = fields.filter(field => field.type === 'lookup').flatMap(field => {
      const target = lookupTarget(fields, field)
      return target ? [{ field, target }] : []
    })
    if (!configured.length) return {}
    const sources = await tx.select({ databaseId: databases.id, pageId: databases.pageId, fields: databases.fields }).from(databases)
      .innerJoin(pages, and(eq(databases.teamId, pages.teamId), eq(databases.pageId, pages.id), isNull(pages.deletedAt)))
      .where(and(eq(databases.teamId, teamId), inArray(databases.id, [...new Set(configured.map(item => item.target))])))
    const byId = new Map(sources.map(source => [source.databaseId, source]))
    return Object.fromEntries(configured.flatMap(({ field, target }) => {
      const source = byId.get(target)
      const column = source?.fields.find(item => item.id === field.lookup!.sourceFieldId && item.type !== 'lookup')
      return source && column ? [[field.id, { field: column, databaseId: source.databaseId, pageId: source.pageId }]] : []
    }))
  }
  /** Position between a row and the next one; the whole list is renumbered when there is no room left. */
  const positionAfter = async (databaseId: string, afterId: string | null, skip?: string): Promise<number> => {
    const read = async () => (await tx.select({ id: databaseRows.id, position: databaseRows.position }).from(databaseRows).where(rowsOf(databaseId)).orderBy(...order)).filter(row => row.id !== skip)
    for (let attempt = 0; ; attempt++) {
      const rows = await read()
      const index = afterId ? rows.findIndex(row => row.id === afterId) : -1
      if (afterId && index < 0) return (rows.at(-1)?.position ?? 0) + 1
      const before = rows[index]?.position
      const next = rows[index + 1]?.position
      if (before === undefined) return (next ?? 1) - 1
      if (next === undefined) return before + 1
      if (next - before > MIN_GAP || attempt) return (before + next) / 2
      await tx.execute(sql`
        update database_rows r set position = n.position from (
          select id, row_number() over (order by position, created_at, id) as position from database_rows where team_id = ${teamId} and database_id = ${databaseId}
        ) n where r.id = n.id and r.team_id = ${teamId}`)
    }
  }
  const last = async (databaseId: string) => {
    const [row] = await tx.select({ last: sql<number>`coalesce(max(${databaseRows.position}), 0)` }).from(databaseRows).where(rowsOf(databaseId))
    return Number(row?.last ?? 0) + 1
  }

  return {
    /** Databases of live pages. */
    list: (): Promise<DatabaseSummary[]> =>
      tx.select(summary).from(databases)
        .innerJoin(pages, and(eq(pages.teamId, databases.teamId), eq(pages.id, databases.pageId)))
        .where(and(eq(databases.teamId, teamId), isNull(pages.deletedAt)))
        .orderBy(asc(databases.title)),

    /** Rows that contain every word, by prefix and without accents. Those of trashed pages are left out. */
    async search(query: string): Promise<RowResult[]> {
      const prefix = toPrefixQuery(query)
      if (!prefix) return []
      const result = await tx.execute<RowResult & Record<string, unknown>>(sql`
        with q as (select to_tsquery('folio_fr', ${prefix}) as query),
        hits as (
          select r.id, r.database_id, r.search_text, r.updated_at, d.title as database_title, d.icon, d.color, coalesce(r.values->>(d.fields->0->>'id'), '') as title, ts_rank(r.search, q.query) as rank
          from database_rows r
          join databases d on d.id = r.database_id and d.team_id = r.team_id
          join pages p on p.id = d.page_id and p.team_id = d.team_id, q
          where r.team_id = ${teamId} and p.deleted_at is null and r.search @@ q.query
          order by rank desc, r.updated_at desc limit 20
        )
        select h.id, h.database_id as "databaseId", h.database_title as "databaseTitle", h.icon, h.color, left(h.title, 300) as title,
          ts_headline('folio_fr', translate(h.search_text, E'\n', ' '), q.query, ${'StartSel="\u0001", StopSel="\u0002", MaxFragments=1, MaxWords=22, MinWords=8'}) as snippet
        from hits h, q order by h.rank desc, h.updated_at desc`)
      return result.rows
    },

    async get(id: string, includeLookups = true): Promise<DatabaseContent> {
      const { deletedAt, ...database } = await find(id)
      const rows: Row[] = await tx.select(rowColumns).from(databaseRows).where(rowsOf(id)).orderBy(...order)
      const shown = database.fields.filter(isFileField)
      const fileIds = new Set(rows.flatMap(row => shown.flatMap(field => (row.values[field.id] as string[] | undefined) ?? [])))
      const relations = database.fields.filter(field => field.type === 'rowRelation')
      const linked = new Set(rows.flatMap(row => relations.flatMap(field => (row.values[field.id] as string[] | undefined) ?? [])))
      const lookupSources = includeLookups ? await resolveLookups(database.fields) : {}
      const lookups = database.fields.flatMap(field => {
        const source = lookupSources[field.id]
        return source && field.lookup ? [{ id: field.id, relation: field.lookup.relationFieldId, source }] : []
      })
      const linkedRows = linked.size ? await liveRows(!!lookups.length).where(and(eq(databaseRows.teamId, teamId), matchingRows(linked))) : []
      const targets = new Map(linkedRows.map(row => [row.id, row]))
      const lookupRowIds = new Set<string>()
      for (const row of rows) {
        for (const field of relations) {
          const value = row.values[field.id] as string[] | undefined
          if (!value) continue
          const visible = value.filter(id => targets.get(id)?.databaseId === field.targetDatabaseId)
          if (visible.length) row.values[field.id] = visible
          else {
            const { [field.id]: _removed, ...values } = row.values
            row.values = values
          }
        }
        for (const { id, relation, source } of lookups) {
          const values: CellValue[] = []
          for (const linkedId of (row.values[relation] as string[] | undefined) ?? []) {
            const raw = targets.get(linkedId)?.values[source.field.id]
            const normalized = normalizeValue(source.field, raw)
            const value = normalized ?? (source.field.type === 'checkbox' && normalized === null ? false : undefined)
            if (value === undefined) continue
            values.push(value)
            if (Array.isArray(value) && isFileField(source.field)) value.forEach(fileId => fileIds.add(fileId))
            if (Array.isArray(value) && source.field.type === 'rowRelation') value.forEach(rowId => { if (!targets.has(rowId)) lookupRowIds.add(rowId) })
          }
          if (values.length) (row.lookups ??= {})[id] = values
        }
      }
      const [found, additionalLinks] = await Promise.all([
        fileIds.size ? tx.select({ id: files.id, filename: files.filename, mime: files.mime, size: files.size }).from(files).where(and(eq(files.teamId, teamId), sql`${files.id} in ${uuidList(fileIds)}`, isNotNull(files.uploadedAt))) : [],
        lookupRowIds.size ? liveRows().where(and(eq(databaseRows.teamId, teamId), matchingRows(lookupRowIds))) : [],
      ])
      return { ...database, readOnly: deletedAt !== null, rows, files: found, lookupSources, linkedRows: [...linkedRows, ...additionalLinks].map(({ values: _values, ...link }) => link) }
    },

    async fields(id: string): Promise<Field[]> {
      const database = await find(id)
      if (database.deletedAt) throw new NotFoundError()
      return database.fields
    },

    async rowLinks(id: string): Promise<RowLink[]> {
      if ((await find(id)).deletedAt) throw new NotFoundError()
      const rows = await liveRows().where(rowsOf(id)).orderBy(...order)
      return rows.map(({ values: _values, ...link }) => link)
    },

    async incomingRowLinks(id: string, rowId: string): Promise<IncomingRowLink[]> {
      const [row] = await liveRows().where(ownRow(id, rowId))
      if (!row) throw new NotFoundError()
      const result = await tx.execute<IncomingRowLink & Record<string, unknown>>(sql`
        select r.id, d.id as "databaseId", d.title as "databaseTitle", coalesce(r.values->>(d.fields->0->>'id'), '') as title
        from databases d
        join pages p on p.team_id = d.team_id and p.id = d.page_id and p.deleted_at is null
        join database_rows r on r.team_id = d.team_id and r.database_id = d.id
        where d.team_id = ${teamId} and d.fields @> ${JSON.stringify([{ type: 'rowRelation', targetDatabaseId: id }])}::jsonb
          and exists (
            select from jsonb_array_elements(d.fields) as f(field)
            where field->>'type' = 'rowRelation' and field->>'targetDatabaseId' = ${id}
              and (r.values->(field->>'id')) ? ${rowId}
          )
        order by d.title, d.id, r.position, r.created_at, r.id
      `)
      return result.rows
    },

    /** Safe to send twice: the second call returns what the first one created. */
    async create(input: NewDatabase): Promise<void> {
      const [page] = await tx.select({ id: pages.id }).from(pages).where(and(eq(pages.teamId, teamId), eq(pages.id, input.pageId), isNull(pages.deletedAt)))
      if (!page) throw new NotFoundError()
      const fields = input.fields.map(sanitizeField)
      if (!fields.length || fields.length > LIMITS.fields || fields.some(field => !field) || fields[0]!.type !== 'text') throw new InvalidError()
      const known = fields as Field[]
      for (const field of known) {
        await checkTarget(input.id, field)
        await checkLookup(known, field)
      }
      const views = input.views.map(view => sanitizeView(view, known))
      if (!views.length || views.length > LIMITS.views || views.some(view => !view)) throw new InvalidError()
      if (new Set(known.map(field => field.id)).size !== known.length || new Set(views.map(view => view!.id)).size !== views.length) throw new InvalidError()
      await tx.insert(databases).values({ ...input, teamId, fields: known, views: views as View[] }).onConflictDoNothing()
      await find(input.id)
    },

    async update(id: string, patch: { title?: string, icon?: string, color?: string }): Promise<void> {
      await writable(id, 'update')
      await touch(id, patch)
    },

    async remove(id: string): Promise<void> {
      await writable(id, 'update')
      await tx.delete(databases).where(own(id))
    },

    /** Adds or replaces a field. Existing values follow a change of type, as far as they can be read in the new one. */
    async putField(id: string, input: unknown, index?: number, removedOptions: string[] = []): Promise<void> {
      const field = sanitizeField(input)
      if (!field) throw new InvalidError()
      const { fields, views } = await writable(id, 'update')
      const at = fields.findIndex(item => item.id === field.id)
      if (at === 0 && field.type !== 'text') throw new InvalidError()
      if (at < 0 && fields.length >= LIMITS.fields) throw new ConflictError('too_many_fields')
      const previous = fields[at]
      if (field.type === 'rowRelation' && previous?.type === 'rowRelation') {
        if (previous.targetDatabaseId !== field.targetDatabaseId) throw new InvalidError()
      }
      else await checkTarget(id, field)
      if (field.lookup && (previous?.lookup?.relationFieldId !== field.lookup.relationFieldId || previous.lookup.sourceFieldId !== field.lookup.sourceFieldId)) await checkLookup(fields, field)
      const next = fields.filter(item => item.id !== field.id)
      // Nothing goes before the title field.
      const target = at === 0 ? 0 : Math.max(1, Math.min(index ?? (at < 0 ? next.length : at), next.length))
      next.splice(target, 0, field)

      // Options disappear only when asked: someone else may have added one meanwhile.
      if (previous?.type === field.type && field.options) {
        field.options.push(...(previous.options ?? []).filter(option => !removedOptions.includes(option.id) && !field.options!.some(item => item.id === option.id)))
        field.options = field.options.filter(option => !removedOptions.includes(option.id))
        if (field.options.length > LIMITS.options) throw new ConflictError('too_many_options')
      }

      const optionsChanged = previous?.options?.some(option => !field.options?.some(item => item.id === option.id))
      const renamed = previous?.options?.some(option => field.options?.some(item => item.id === option.id && item.name !== option.name))
      if (previous && (previous.type !== field.type || optionsChanged || renamed)) {
        const rows = await tx.select(rowColumns).from(databaseRows).where(and(rowsOf(id), sql`${databaseRows.values} ? ${field.id}`))
        const selecting = field.type === 'select' || field.type === 'multiSelect'
        if (selecting && previous.type === 'text' && !field.options?.length) {
          const names = [...new Set(rows.flatMap((row) => {
            const text = String(row.values[field.id])
            return (field.type === 'select' ? [text] : text.split(',')).map(name => name.trim().slice(0, LIMITS.name)).filter(Boolean)
          }))].slice(0, LIMITS.options)
          field.options = names.map((name, i) => ({ id: crypto.randomUUID(), name, color: OPTION_COLORS[i % OPTION_COLORS.length]! }))
        }
        for (const row of rows) {
          const current = row.values[field.id]!
          const kept = field.options ?? []
          const value = previous.type === field.type
            ? Array.isArray(current) ? current.filter(item => kept.some(option => option.id === item)) : kept.some(option => option.id === current) ? current : null
            : convertValue(current, previous, field)
          const { [field.id]: _old, ...values } = row.values
          if (value !== null && !(Array.isArray(value) && !value.length)) values[field.id] = value
          await tx.update(databaseRows).set({ values, searchText: rowSearchText(next, values) }).where(ownRow(id, row.id))
        }
      }
      const relationChanged = previous && previous.type !== field.type && (previous.type === 'rowRelation' || field.type === 'rowRelation' || previous.type === 'lookup' || field.type === 'lookup')
      const compatible = relationChanged ? views.map(view => ({
        ...view, filter: { ...view.filter, conditions: view.filter.conditions.filter(condition => condition.fieldId !== field.id) },
      })) : views
      await touch(id, { fields: next, views: compatible.map(view => sanitizeView(view, next)!) })
    },

    async removeField(id: string, fieldId: string): Promise<void> {
      const { fields, views } = await writable(id, 'update')
      const at = fields.findIndex(field => field.id === fieldId)
      if (at < 0) return
      if (at === 0) throw new ConflictError('title_field')
      const next = fields.filter(field => field.id !== fieldId)
      await touch(id, { fields: next, views: views.map(view => sanitizeView(view, next)!) })
      const rows = await tx.update(databaseRows).set({ values: sql`${databaseRows.values} - ${fieldId}::text` }).where(and(rowsOf(id), sql`${databaseRows.values} ? ${fieldId}`)).returning(rowColumns)
      for (const row of rows) await tx.update(databaseRows).set({ searchText: rowSearchText(next, row.values) }).where(ownRow(id, row.id))
    },

    async putView(id: string, input: unknown, index?: number): Promise<void> {
      const { fields, views } = await writable(id, 'update')
      const view = sanitizeView(input, fields)
      if (!view) throw new InvalidError()
      const at = views.findIndex(item => item.id === view.id)
      if (at < 0 && views.length >= LIMITS.views) throw new ConflictError('too_many_views')
      const next = views.filter(item => item.id !== view.id)
      next.splice(Math.max(0, Math.min(index ?? (at < 0 ? next.length : at), next.length)), 0, view)
      await touch(id, { views: next })
    },

    async removeView(id: string, viewId: string): Promise<void> {
      const { views } = await writable(id, 'update')
      if (!views.some(view => view.id === viewId)) return
      if (views.length === 1) throw new ConflictError('last_view')
      await touch(id, { views: views.filter(view => view.id !== viewId) })
    },

    /** `afterId`: undefined is the end, null the beginning. Safe to send twice. */
    async insertRow(id: string, input: { id: string, values: Record<string, unknown>, afterId?: string | null }): Promise<Row> {
      const { fields } = await writable(id, 'update')
      const [existing] = await tx.select(rowColumns).from(databaseRows).where(ownRow(id, input.id))
      if (existing) return existing
      const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(databaseRows).where(rowsOf(id))
      if ((count?.total ?? 0) >= LIMITS.rows) throw new ConflictError('too_many_rows')
      const { values } = await checkedValues(fields, input.values)
      const position = input.afterId === undefined ? await last(id) : await positionAfter(id, input.afterId)
      const [row] = await tx.insert(databaseRows).values({ id: input.id, teamId, databaseId: id, position, values, searchText: rowSearchText(fields, values) }).onConflictDoNothing().returning(rowColumns)
      if (!row) throw new NotFoundError()
      await touch(id)
      return row
    },

    /** Only the given cells change: two people can edit two cells of the same row. */
    async updateRow(id: string, rowId: string, input: Record<string, unknown>): Promise<Row> {
      const { fields } = await writable(id, 'share')
      const { values, cleared } = await checkedValues(fields, input)
      let merged = sql`${databaseRows.values} || ${JSON.stringify(values)}::jsonb`
      for (const fieldId of cleared) merged = sql`(${merged}) - ${fieldId}::text`
      const [row] = await tx.update(databaseRows).set({ values: merged, updatedAt: new Date() }).where(ownRow(id, rowId)).returning(rowColumns)
      if (!row) throw new NotFoundError()
      await tx.update(databaseRows).set({ searchText: rowSearchText(fields, row.values) }).where(ownRow(id, rowId))
      return row
    },

    /** Append missing rows in the given order; return only ids inserted by this call. */
    async insertRows(id: string, input: { id: string, values: Record<string, unknown> }[]): Promise<string[]> {
      if (!input.length) return []
      const { fields } = await writable(id, 'update')
      const existing = await tx.select({ id: databaseRows.id }).from(databaseRows).where(rowsOf(id))
      const seen = new Set(existing.map(row => row.id))
      const prepared = []
      let position = await last(id)
      for (const row of input) {
        if (seen.has(row.id)) continue
        if (seen.size >= LIMITS.rows) throw new ConflictError('too_many_rows')
        seen.add(row.id)
        const { values } = await checkedValues(fields, row.values)
        prepared.push({ id: row.id, teamId, databaseId: id, position: position++, values, searchText: rowSearchText(fields, values) })
      }
      if (!prepared.length) return []
      // Another database or team claiming one of these ids causes the whole import transaction to fail.
      const inserted = await tx.insert(databaseRows).values(prepared).returning({ id: databaseRows.id })
      await touch(id)
      return inserted.map(row => row.id)
    },

    async moveRow(id: string, rowId: string, afterId: string | null): Promise<void> {
      await writable(id, 'update')
      const [row] = await tx.select({ id: databaseRows.id }).from(databaseRows).where(ownRow(id, rowId))
      if (!row) throw new NotFoundError()
      await tx.update(databaseRows).set({ position: await positionAfter(id, afterId, rowId) }).where(ownRow(id, rowId))
    },

    /** Deleting twice is not an error: the request may have been sent again. */
    async removeRow(id: string, rowId: string): Promise<void> {
      await writable(id, 'update')
      await tx.delete(databaseRows).where(ownRow(id, rowId))
    },
  }
}

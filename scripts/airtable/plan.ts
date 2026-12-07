import { createHash } from 'node:crypto'
import { isImageType, MAX_ATTACHMENT_SIZE, MAX_FILE_SIZE } from '../../apps/web/shared/utils/constants.ts'
import { type Field, type FieldType, LIMITS, newView, normalizeValue, OPTION_COLORS, type RowValues } from '../../packages/db/src/model.ts'
import { type AirtableBase, type AirtableField, attachmentUrl } from './client.ts'

/** Source IDs give the same destination IDs on every run, in this team only. */
export function importId(teamId: string, baseId: string, ...parts: string[]): string {
  const hash = createHash('sha256').update(JSON.stringify(['folio/airtable/v1', teamId, baseId, ...parts])).digest()
  hash[6] = (hash[6]! & 0x0F) | 0x80
  hash[8] = (hash[8]! & 0x3F) | 0x80
  const hex = hash.subarray(0, 16).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

type MakeId = (...parts: string[]) => string
export interface ImportAttachment {
  id: string
  pageId: string
  tableId: string
  recordId: string
  fieldId: string
  sourceId: string
  filename: string
  mime: string
  size: number | null
  url: URL
}
interface ImportRow { id: string, values: RowValues, links: RowValues }
interface ImportTable {
  sourceId: string
  databaseId: string
  pageId: string
  blockId: string
  title: string
  fields: Field[]
  rows: ImportRow[]
  view: ReturnType<typeof newView>
}

const currencies: Record<string, string> = { '€': 'EUR', 'EUR': 'EUR', '$': 'USD', 'USD': 'USD', '£': 'GBP', 'GBP': 'GBP', 'CHF': 'CHF', 'CA$': 'CAD', 'CAD': 'CAD', '¥': 'JPY', 'JPY': 'JPY' }
const native: Record<string, FieldType> = {
  singleLineText: 'text', multilineText: 'text', richText: 'text', email: 'text', phoneNumber: 'text',
  number: 'number', percent: 'number', duration: 'number', rating: 'number', count: 'number', autoNumber: 'number', currency: 'currency',
  date: 'date', checkbox: 'checkbox', url: 'url', singleSelect: 'select', multipleSelects: 'multiSelect', multipleAttachments: 'file',
}
const computed = new Set(['formula', 'rollup', 'count', 'multipleLookupValues', 'createdTime', 'lastModifiedTime', 'aiText', 'autoNumber'])
const timestamps = new Set(['dateTime', 'createdTime', 'lastModifiedTime'])
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const string = (value: unknown) => typeof value === 'string' ? value : ''
const plainText = (value: unknown): string => typeof value === 'string' ? value : value === null || value === undefined ? '' : JSON.stringify(value)
const choiceName = (value: unknown) => typeof value === 'string' ? value : string(object(value).name)
const same = (allowed: readonly string[], value: string) => allowed.includes(value)

function fieldOf(source: AirtableField, id: string, type: FieldType, options: Record<string, unknown>, makeId: MakeId): Field {
  const field: Field = { id, name: source.name.trim(), type }
  if (type === 'text' && same(['multilineText', 'richText', 'aiText', 'formula', 'rollup', 'multipleLookupValues'], source.type)) field.multiline = true
  if (type === 'currency') field.currency = currencies[string(options.symbol).trim()]
  if ((type === 'select' || type === 'multiSelect') && Array.isArray(options.choices)) {
    field.options = options.choices.map((raw, index) => {
      const option = object(raw)
      const color = OPTION_COLORS.find(color => string(option.color).startsWith(color))
      return { id: makeId('option', source.id, string(option.id) || String(index)), name: string(option.name), color: color ?? 'gray' }
    })
  }
  return field
}

export function validAttachmentSize(mime: string, size: unknown): size is number {
  return typeof size === 'number' && Number.isSafeInteger(size) && size > 0 && size <= (isImageType(mime) ? MAX_FILE_SIZE : MAX_ATTACHMENT_SIZE)
}

function attachment(value: unknown): Omit<ImportAttachment, 'id' | 'pageId' | 'tableId' | 'recordId' | 'fieldId'> | null {
  const raw = object(value)
  const url = attachmentUrl(raw.url)
  const sourceId = string(raw.id)
  const filename = string(raw.filename)
  const mime = string(raw.type).toLowerCase() || 'application/octet-stream'
  const size = raw.size ?? null
  if (!url || !/^att[\da-z]+$/i.test(sourceId) || !filename.trim() || filename.length > 255 || /[\0\r\n]/.test(filename)) return null
  if (!/^[-\w.+]+\/[-\w.+]+$/.test(mime) || mime.length > 127) return null
  if (size !== null && !validAttachmentSize(mime, size)) return null
  return { sourceId, filename, mime, size, url }
}

export function findAttachment(values: unknown, sourceId: string): URL | null {
  const raw = Array.isArray(values) ? values.flat(Infinity).find(value => object(value).id === sourceId) : undefined
  return attachmentUrl(object(raw).url)
}

export function planImport(base: AirtableBase, teamId: string, locale = 'fr') {
  const makeId: MakeId = (...parts) => importId(teamId, base.id, ...parts)
  const problems: string[] = []
  const conversions: { table: string, field: string, airtable: string, folio: string, handling: 'snapshot' | 'conversion' }[] = []
  const urlFallbacks: { table: string, field: string, textField: string, cells: number }[] = []
  const attachments = new Map<string, ImportAttachment>()
  const tablesById = new Map(base.tables.map(table => [table.id, table]))
  const recordIds = new Map(base.tables.map(table => [table.id, new Set(table.records.map(row => row.id))]))
  const tables: ImportTable[] = []
  if (!base.name.trim() || base.name.length > 300 || base.name.includes('\0')) problems.push('The base name does not fit in Folio')

  for (const table of base.tables) {
    const databaseId = makeId('database', table.id)
    const pageId = makeId('page', table.id)
    const columns = new Map(table.fields.map(field => [field.id, field]))
    const primary = columns.get(table.primaryFieldId)
    if (!primary || table.fields.length > LIMITS.fields || table.records.length > LIMITS.rows) problems.push(`${table.name} (${table.id}): missing primary field or exceeds Folio limits (${LIMITS.fields} fields and ${LIMITS.rows} rows)`)
    if (table.records.length !== recordIds.get(table.id)!.size) problems.push(`${table.name} (${table.id}): Airtable returned duplicate records`)
    if (!table.name.trim() || table.name.length > 300 || table.name.includes('\0')) problems.push(`${table.id}: table name does not fit in Folio`)
    const ordered = primary ? [primary, ...table.fields.filter(field => field.id !== primary.id)] : table.fields
    const fields = ordered.map((column): Field => {
      const id = makeId('field', column.id)
      const options = column.options ?? {}
      const title = column.id === table.primaryFieldId
      if (!column.name.trim() || column.name.trim().length > LIMITS.name || column.name.includes('\0')) problems.push(`${table.name} / ${column.id}: field name does not fit in Folio`)
      const linkTarget = string(options.linkedTableId)
      if (!title && column.type === 'multipleRecordLinks') {
        if (!tablesById.has(linkTarget)) problems.push(`${table.name} / ${column.name}: linked table is missing from this base`)
        if (linkTarget === table.id) problems.push(`${table.name} / ${column.name}: Folio relations require another table`)
        return { id, name: column.name, type: 'rowRelation', targetDatabaseId: makeId('database', linkTarget) }
      }
      if (!title && column.type === 'multipleLookupValues' && options.isValid !== false) {
        const relation = columns.get(string(options.recordLinkFieldId))
        const sourceId = string(options.fieldIdInLinkedTable)
        const source = tablesById.get(string(relation?.options?.linkedTableId))?.fields.find(field => field.id === sourceId)
        if (relation?.type === 'multipleRecordLinks' && relation.id !== table.primaryFieldId && source && source.type !== 'multipleLookupValues') {
          return { id, name: column.name, type: 'lookup', lookup: { relationFieldId: makeId('field', relation.id), sourceFieldId: makeId('field', sourceId) } }
        }
      }
      const result = object(options.result)
      const inferred = native[string(result.type)]
      const resultType = same(['formula', 'rollup'], column.type) || (column.type === 'multipleLookupValues' && inferred === 'file') ? inferred : undefined
      const candidate = title ? 'text' : native[column.type] ?? resultType ?? 'text'
      const settings = candidate === native[column.type] ? options : object(result.options)
      const type = candidate === 'currency' && !currencies[string(settings.symbol).trim()] ? 'number' : candidate
      let field = fieldOf(column, id, type, settings, makeId)
      if (computed.has(column.type) && column.type !== 'multipleLookupValues' && field.type !== 'text' && field.type !== 'file'
        && table.records.some(row => row.fields[column.id] != null && parseValue(field, row.fields[column.id]) === undefined)) {
        field = fieldOf(column, id, 'text', {}, makeId)
      }
      if (computed.has(column.type) || timestamps.has(column.type) || field.type !== native[column.type]) {
        conversions.push({ table: table.name, field: column.name, airtable: column.type, folio: field.type, handling: computed.has(column.type) ? 'snapshot' : 'conversion' })
      }
      if (field.options && (field.options.length > LIMITS.options || field.options.some(option => !option.name.trim() || option.name.trim().length > LIMITS.name || option.name.includes('\0')))) {
        problems.push(`${table.name} / ${column.name}: options exceed Folio limits`)
      }
      return field
    })
    const urlTextFields = new Map<string, Field>()
    const names = new Set(fields.map(field => field.name.trim().toLowerCase()))
    for (const [index, column] of ordered.entries()) {
      const field = fields[index]!
      if (field.type !== 'url') continue
      const cells = table.records.filter(record => record.fields[column.id] != null && parseValue(field, record.fields[column.id]) === undefined).length
      if (!cells) continue
      const label = locale === 'en' ? 'Airtable text' : 'texte Airtable'
      let suffix = ` (${label})`
      let name = field.name.slice(0, LIMITS.name - suffix.length) + suffix
      for (let number = 2; names.has(name.toLowerCase()); number++) {
        suffix = ` (${label} ${number})`
        name = field.name.slice(0, LIMITS.name - suffix.length) + suffix
      }
      names.add(name.toLowerCase())
      urlTextFields.set(column.id, { id: makeId('url-text', column.id), name, type: 'text' })
      urlFallbacks.push({ table: table.name, field: field.name, textField: name, cells })
    }
    if (fields.length <= LIMITS.fields && fields.length + urlTextFields.size > LIMITS.fields) problems.push(`${table.name}: preserving invalid URLs would exceed the Folio field limit`)
    fields.push(...urlTextFields.values())
    const rows = table.records.map((record): ImportRow => {
      const values: RowValues = {}
      const links: RowValues = {}
      for (const [index, column] of ordered.entries()) {
        const field = fields[index]!
        if (field.type === 'lookup') continue
        const raw = record.fields[column.id] ?? (column.type === 'createdTime' ? record.createdTime : undefined)
        if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && !raw.length)) continue
        const cell = `${table.name} / ${column.name} / ${record.id}`
        if (field.type === 'rowRelation') {
          const target = string(column.options?.linkedTableId)
          if (!Array.isArray(raw) || raw.length > LIMITS.rowRelations || raw.some(id => typeof id !== 'string' || !recordIds.get(target)?.has(id))) {
            problems.push(`${cell}: missing linked record or relation exceeds Folio limits`)
          }
          else if (raw.length) links[field.id] = [...new Set(raw.map(id => makeId('row', target, id)))]
          continue
        }
        if (field.type === 'file') {
          const files = Array.isArray(raw) ? raw.flat(Infinity).map(attachment) : []
          if (!Array.isArray(raw) || files.length > LIMITS.files || files.some(value => !value)) {
            problems.push(`${cell}: unsupported attachment metadata or size (25 MiB per image, 200 MiB per attachment, ${LIMITS.files} files per cell)`)
            continue
          }
          const ids = files.flatMap((file) => {
            if (!file) return []
            const id = makeId('file', table.id, file.sourceId)
            const known = attachments.get(id)
            if (known) {
              const sizesDiffer = known.size !== null && file.size !== null && known.size !== file.size
              if (sizesDiffer || known.mime !== file.mime || known.filename !== file.filename) problems.push(`${cell}: conflicting Airtable attachment metadata`)
              known.size ??= file.size
            }
            if (!known) attachments.set(id, { ...file, id, pageId, tableId: table.id, recordId: record.id, fieldId: column.id })
            return [id]
          })
          if (ids.length) values[field.id] = [...new Set(ids)]
          continue
        }
        const value = parseValue(field, raw)
        if (value !== undefined) {
          if (value !== null) values[field.id] = value
          continue
        }
        const textField = urlTextFields.get(column.id)
        const original = textField && parseValue(textField, raw)
        if (textField && typeof original === 'string') values[textField.id] = original
        else problems.push(`${cell}: value does not fit the Folio ${field.type} field`)
      }
      return { id: makeId('row', table.id, record.id), values, links }
    })
    tables.push({ sourceId: table.id, databaseId, pageId, blockId: makeId('block', table.id), title: table.name, fields, rows, view: newView(makeId('view', table.id), locale === 'en' ? 'Table' : 'Tableau', 'table') })
  }

  const files = [...attachments.values()]
  return {
    id: base.id,
    title: base.name,
    pageId: makeId('root'),
    tables,
    files,
    problems,
    report: {
      base: { id: base.id, name: base.name },
      tables: tables.map((table, i) => ({
        name: table.title, rows: table.rows.length, fields: table.fields.length, lookups: table.fields.filter(field => field.type === 'lookup').length,
        views: (base.tables[i]?.views ?? []).map(view => ({ name: view.name, type: view.type })),
      })),
      rows: tables.reduce((count, table) => count + table.rows.length, 0),
      attachments: { files: files.length, bytes: files.reduce((total, file) => total + (file.size ?? 0), 0), unknownSizes: files.filter(file => file.size === null).length },
      conversions,
      urlFallbacks,
      problems,
    },
  }
}

function parseValue(field: Field, input: unknown) {
  let value = input
  if (field.type === 'text') {
    value = plainText(input)
    if ((value as string).length > LIMITS.text || (value as string).includes('\0')) return undefined
  }
  else if (field.type === 'url') {
    if (typeof input !== 'string' || input.trim().length > LIMITS.url || input.includes('\0')) return undefined
    value = input.trim()
  }
  else if (field.type === 'select' || field.type === 'multiSelect') {
    if (field.type === 'multiSelect' && !Array.isArray(input)) return undefined
    const ids = (Array.isArray(input) ? input : [input]).map(option => field.options?.find(item => item.name === choiceName(option))?.id)
    if (ids.some(id => !id) || (field.type === 'select' && ids.length !== 1)) return undefined
    value = field.type === 'select' ? ids[0] : ids
  }
  return normalizeValue(field, value)
}

export type ImportPlan = ReturnType<typeof planImport>

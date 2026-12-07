/** Typed fields, views, filters and sorts of a database. Pure code: shared by the server, the interface and, later, the MCP. */

export const FIELD_TYPES = ['text', 'number', 'currency', 'date', 'select', 'multiSelect', 'checkbox', 'url', 'file', 'image', 'relation', 'rowRelation', 'lookup'] as const
export type FieldType = (typeof FIELD_TYPES)[number]
export const OPTION_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const
export type OptionColor = (typeof OPTION_COLORS)[number]
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'JPY'] as const

export interface FieldOption { id: string, name: string, color: OptionColor }
export interface Lookup { relationFieldId: string, sourceFieldId: string }
/** The first field is the title of a row: always a text, it cannot be removed. */
export interface Field {
  id: string
  name: string
  type: FieldType
  /** select, multiSelect */
  options?: FieldOption[]
  /** currency */
  currency?: string
  /** text: shown on several lines in a table, where Shift+Enter starts a new line. */
  multiline?: boolean
  /** relation: the picker suggests the pages below this one, and creates new ones there. */
  rootPageId?: string | null
  /** rowRelation: the database that owns the linked rows. */
  targetDatabaseId?: string
  lookup?: Lookup
}

export type CellValue = string | number | boolean | string[]
export type RowValues = Record<string, CellValue>
export interface Row { id: string, position: number, values: RowValues, lookups?: Record<string, CellValue[]> }
export interface RowLink { id: string, databaseId: string, title: string }
export interface LookupSource { databaseId: string, pageId: string, field: Field }

export const FILTER_OPERATORS = ['contains', 'notContains', 'is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'] as const
export type FilterOperator = (typeof FILTER_OPERATORS)[number]
export interface FilterCondition { id: string, fieldId: string, operator: FilterOperator, value?: CellValue | null }
export interface Filter { match: 'all' | 'any', conditions: FilterCondition[] }
export interface Sort { fieldId: string, direction: 'asc' | 'desc' }
export const SUMMARIES = ['count', 'sum', 'average', 'min', 'max'] as const
export type Summary = (typeof SUMMARIES)[number]

export const VIEW_TYPES = ['table', 'list'] as const
export interface View {
  id: string
  name: string
  type: (typeof VIEW_TYPES)[number]
  filter: Filter
  sorts: Sort[]
  hidden: string[]
  widths: Record<string, number>
  summaries: Record<string, Summary>
}

export const LIMITS = { rows: 5000, fields: 50, views: 20, options: 200, conditions: 30, sorts: 10, text: 100_000, url: 2000, name: 100, relations: 100, rowRelations: 5000, files: 20 } as const

/** Fields whose values are ids of the `files` table. */
export const isFileField = (field: Pick<Field, 'type'>) => field.type === 'file' || field.type === 'image'

export const OPERATORS: Record<FieldType, FilterOperator[]> = {
  text: ['contains', 'notContains', 'is', 'isNot', 'empty', 'notEmpty'],
  url: ['contains', 'notContains', 'is', 'isNot', 'empty', 'notEmpty'],
  number: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
  currency: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
  date: ['is', 'isNot', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'],
  select: ['is', 'isNot', 'empty', 'notEmpty'],
  multiSelect: ['contains', 'notContains', 'empty', 'notEmpty'],
  checkbox: ['is'],
  relation: ['contains', 'notContains', 'empty', 'notEmpty'],
  rowRelation: ['contains', 'notContains', 'empty', 'notEmpty'],
  lookup: ['contains', 'notContains', 'empty', 'notEmpty'],
  file: ['empty', 'notEmpty'],
  image: ['empty', 'notEmpty'],
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)
 
const cleanText = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\0/g, '').slice(0, max) : '')

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null
}
function httpUrl(value: unknown): string | null {
  const text = cleanText(value, LIMITS.url).trim()
  if (!text) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  }
  catch { return null }
}

/** The stored form of a value; `null` is empty, `undefined` is invalid for this field. */
export function normalizeValue(field: Field, value: unknown): CellValue | null | undefined {
  if (field.type === 'lookup') return undefined
  if (value === null || value === undefined || value === '') return null
  switch (field.type) {
    case 'text': return typeof value === 'string' ? cleanText(value, LIMITS.text) || null : undefined
    case 'number':
    case 'currency': return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e15 ? value : undefined
    case 'date': return isoDate(value) ?? undefined
    case 'url': return httpUrl(value) ?? undefined
    case 'checkbox': return typeof value === 'boolean' ? value || null : undefined
    case 'select': return field.options?.some(option => option.id === value) ? value as string : undefined
    case 'multiSelect': {
      if (!Array.isArray(value)) return undefined
      const known = field.options ?? []
      const ids = [...new Set(value)]
      if (!ids.every(id => known.some(option => option.id === id))) return undefined
      return ids.length ? ids : null
    }
    case 'relation':
    case 'rowRelation': {
      const max = field.type === 'relation' ? LIMITS.relations : LIMITS.rowRelations
      if (!Array.isArray(value) || value.length > max || !value.every(isUuid)) return undefined
      return value.length ? [...new Set(value)] : null
    }
    case 'file':
    case 'image': {
      if (!Array.isArray(value) || !value.every(isUuid)) return undefined
      const ids = [...new Set(value)]
      return ids.length > LIMITS.files ? undefined : ids.length ? ids : null
    }
  }
}

/** "1 234,50 €", "1,234.5", "-12": the last separator followed by one or two digits (or more than three) is the decimal one. */
export function parseNumber(input: string): number | null {
  const text = input.replace(/[\s'’]/g, '').replace(/[^\d.,+-]/g, '')
  if (!/\d/.test(text)) return null
  const comma = text.lastIndexOf(',')
  const dot = text.lastIndexOf('.')
  let plain = text
  if (comma >= 0 && dot >= 0) plain = comma > dot ? text.replaceAll('.', '').replace(',', '.') : text.replaceAll(',', '')
  else if (comma >= 0) plain = text.indexOf(',') === comma ? text.replace(',', '.') : text.replaceAll(',', '')
  else if (dot >= 0 && text.indexOf('.') !== dot) plain = text.replaceAll('.', '')
  const value = Number(plain)
  return Number.isFinite(value) && Math.abs(value) < 1e15 ? value : null
}

/** What a value becomes when its field changes type. Select options missing from the new field are created by the caller. */
export function convertValue(value: CellValue | undefined, from: Field, to: Field): CellValue | null {
  if (value === undefined) return null
  const optionName = (id: string) => from.options?.find(option => option.id === id)?.name ?? ''
  const optionId = (name: string) => to.options?.find(option => option.name.toLowerCase() === name.trim().toLowerCase())?.id
  if (from.type === 'select' && to.type === 'multiSelect') return normalizeValue(to, [value]) ?? null
  if (from.type === 'multiSelect' && to.type === 'select') return normalizeValue(to, (value as string[])[0]) ?? null
  if ((from.type === 'number' || from.type === 'currency') && (to.type === 'number' || to.type === 'currency')) return value
  if (isFileField(from) && isFileField(to)) return value
  const isLink = (field: Field) => field.type === 'relation' || field.type === 'rowRelation' || field.type === 'lookup' || isFileField(field)
  if (isLink(from) || isLink(to)) return null
  const text = from.type === 'select' ? optionName(value as string) : from.type === 'multiSelect' ? (value as string[]).map(optionName).join(', ') : from.type === 'checkbox' ? (value ? 'true' : '') : String(value)
  switch (to.type) {
    case 'text': return normalizeValue(to, text) ?? null
    case 'number':
    case 'currency': return parseNumber(text)
    case 'date': return isoDate(text)
    case 'url': return /\s/.test(text) ? null : normalizeValue(to, text) ?? null
    case 'checkbox': return /^(?:true|1|x|oui|yes|vrai)$/i.test(text.trim()) || null
    case 'select': return optionId(text) ?? null
    case 'multiSelect': return normalizeValue(to, text.split(',').map(optionId).filter(Boolean)) ?? null
    default: return null
  }
}

/** False when a change of type would lose something of a value. `to` has the options the change created. */
export function keepsValue(before: CellValue | undefined, after: CellValue | undefined, from: Field, to: Field): boolean {
  if (isEmpty(before) || from.type === to.type) return true
  if (isEmpty(after)) return false
  const names = (field: Field, value: CellValue) => [value].flat().map(id => field.options?.find(option => option.id === id)?.name ?? '')
  const isSelect = (field: Field) => field.type === 'select' || field.type === 'multiSelect'
  if (isSelect(to)) {
    const read = isSelect(from) ? names(from, before!) : to.type === 'select' ? [String(before)] : String(before).split(',')
    const clean = (list: string[]) => [...new Set(list.map(name => name.trim().toLowerCase()).filter(Boolean))].sort().join('\n')
    return clean(read) === clean(names(to, after!))
  }
  // "12 apples" would become 12.
  if ((to.type === 'number' || to.type === 'currency') && typeof before !== 'number') return !/[^\s\d.,'’+-]/u.test(String(before).replace(/[€$£]|\b(?:EUR|USD|GBP|CHF|CAD|JPY)\b/g, ''))
  return true
}

const fold = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const isEmpty = (value: CellValue | undefined) => value === undefined || value === '' || value === false || (Array.isArray(value) && !value.length)

function matches(field: Field, value: CellValue | undefined, { operator, value: expected }: FilterCondition): boolean {
  if (operator === 'empty') return isEmpty(value)
  if (operator === 'notEmpty') return !isEmpty(value)
  if (field.type === 'checkbox') return (value === true) === (expected === true)
  // An unfinished condition filters nothing.
  if (expected === undefined || expected === null || expected === '' || (Array.isArray(expected) && !expected.length)) return true
  const negative = operator === 'isNot' || operator === 'notContains'
  if (value === undefined) return negative
  if (Array.isArray(value)) {
    const wanted = Array.isArray(expected) ? expected : [String(expected)]
    return wanted.some(id => value.includes(id)) !== negative
  }
  if (operator === 'contains' || operator === 'notContains') return fold(String(value)).includes(fold(String(expected))) !== negative
  if (operator === 'is' || operator === 'isNot') {
    const same = typeof value === 'string' && typeof expected === 'string' && field.type === 'text' ? fold(value) === fold(expected) : value === expected
    return same !== negative
  }
  // Numbers, and ISO dates which compare as text.
  if (typeof value !== typeof expected) return false
  const a = value as number
  const b = expected as number
  return operator === 'gt' ? a > b : operator === 'gte' ? a >= b : operator === 'lt' ? a < b : a <= b
}

export interface Labels {
  pageTitle?: (id: string) => string | undefined
  rowTitle?: (id: string) => string | undefined
  fileName?: (id: string) => string | undefined
  lookupField?: (id: string) => Field | undefined
  locale?: string
}

/** A value as text, the way it reads outside of the app. */
export function valueText(field: Field, value: CellValue | undefined, labels: Labels = {}): string {
  if (value === undefined) return ''
  if (field.type === 'select') return field.options?.find(option => option.id === value)?.name ?? ''
  if (field.type === 'multiSelect') return (value as string[]).map(id => field.options?.find(option => option.id === id)?.name ?? '').filter(Boolean).join(', ')
  if (field.type === 'relation') return (value as string[]).map(id => labels.pageTitle?.(id) ?? '').filter(Boolean).join(', ')
  if (field.type === 'rowRelation') return (value as string[]).map(id => labels.rowTitle?.(id) ?? '').filter(Boolean).join(', ')
  if (isFileField(field)) return (value as string[]).map(id => labels.fileName?.(id) ?? '').filter(Boolean).join(', ')
  return String(value)
}

/** The values of a lookup are included only in the read model. */
function readableValue(field: Field, row: Pick<Row, 'values' | 'lookups'>, labels: Labels): CellValue | undefined {
  if (field.type !== 'lookup') return row.values[field.id]
  const source = labels.lookupField?.(field.id)
  const values = row.lookups?.[field.id]
  return source && values?.length ? values.map(value => valueText(source, value, labels)).filter(Boolean).join(', ') || undefined : undefined
}

export function rowValueText(field: Field, row: Pick<Row, 'values' | 'lookups'>, labels: Labels): string {
  return valueText(field, readableValue(field, row, labels), labels)
}

/** What the search index keeps of a row. Linked and computed values are resolved when the database is read. */
export function rowSearchText(fields: Field[], values: RowValues): string {
  return fields.filter(field => field.type !== 'checkbox' && field.type !== 'relation' && field.type !== 'rowRelation' && field.type !== 'lookup' && !isFileField(field)).map((field) => {
    const text = valueText(field, values[field.id])
    return field.type === 'multiSelect' ? text.replaceAll(', ', ' ') : text
  }).filter(Boolean).join('\n').slice(0, 20000)
}

/** Empty values always come last, whatever the direction. */
function compare(field: Field, a: CellValue | undefined, b: CellValue | undefined, direction: Sort['direction'], labels: Labels, collator: Intl.Collator): number {
  if (field.type === 'checkbox') return (Number(a === true) - Number(b === true)) * (direction === 'asc' ? 1 : -1)
  const rank = (value: CellValue | undefined): string | number | null => {
    if (isEmpty(value)) return null
    if (field.type === 'select') {
      const index = field.options?.findIndex(option => option.id === value) ?? -1
      return index < 0 ? null : index
    }
    if (typeof value === 'number') return value
    return valueText(field, value, labels) || null
  }
  const [x, y] = [rank(a), rank(b)]
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
  const order = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y))
  return direction === 'asc' ? order : -order
}

/** Rows of a view: filtered, sorted, then narrowed by a search on what is displayed. */
export function queryRows<T extends Row>(fields: Field[], rows: T[], query: { filter?: Filter, sorts?: Sort[], search?: string }, labels: Labels = {}): T[] {
  const byId = new Map(fields.map(field => [field.id, field]))
  const conditions = (query.filter?.conditions ?? []).filter(condition => byId.has(condition.fieldId))
  const sorts = (query.sorts ?? []).filter(sort => byId.has(sort.fieldId))
  const collator = new Intl.Collator(labels.locale ?? 'fr', { numeric: true, sensitivity: 'base' })
  const words = fold(query.search ?? '').split(/\s+/).filter(Boolean)
  const test = (row: T) => {
    const check = (condition: FilterCondition) => {
      const field = byId.get(condition.fieldId)!
      return matches(field, readableValue(field, row, labels), condition)
    }
    if (conditions.length && !(query.filter!.match === 'any' ? conditions.some(check) : conditions.every(check))) return false
    if (!words.length) return true
    const text = fold(fields.map(field => rowValueText(field, row, labels)).join(' '))
    return words.every(word => text.includes(word))
  }
  const found = rows.filter(test)
  if (!sorts.length) return found
  return found.map((row, index) => ({ row, index })).sort((a, b) => {
    for (const { fieldId, direction } of sorts) {
      const field = byId.get(fieldId)!
      const order = compare(field, readableValue(field, a.row, labels), readableValue(field, b.row, labels), direction, labels, collator)
      if (order) return order
    }
    return a.index - b.index
  }).map(({ row }) => row)
}

export function summarize(field: Field, rows: Row[], summary: Summary): number | null {
  if (field.type === 'lookup') return summary === 'count' ? rows.filter(row => row.lookups?.[field.id]?.length).length : null
  const values = rows.map(row => row.values[field.id]).filter(value => !isEmpty(value))
  if (summary === 'count') return values.length
  const numbers = values.filter((value): value is number => typeof value === 'number')
  if (!numbers.length) return null
  // Cents are summed as integers: 0.1 + 0.2 is 0.3.
  const sum = Math.round(numbers.reduce((total, value) => total + value * 10000, 0)) / 10000
  if (summary === 'sum') return sum
  if (summary === 'average') return sum / numbers.length
  return summary === 'min' ? Math.min(...numbers) : Math.max(...numbers)
}

const clip = (value: unknown) => cleanText(value, LIMITS.name).trim()
const unique = <T>(list: T[], key: (item: T) => string) => [...new Map(list.map(item => [key(item), item])).values()]

/** A field received from a client: null when invalid. */
export function sanitizeField(input: unknown): Field | null {
  const raw = input as Partial<Field> | null
  if (!raw || !isUuid(raw.id) || !FIELD_TYPES.includes(raw.type as FieldType)) return null
  const type = raw.type as FieldType
  const field: Field = { id: raw.id, name: clip(raw.name), type }
  if (type === 'select' || type === 'multiSelect') {
    const list = Array.isArray(raw.options) ? raw.options : []
    if (list.length > LIMITS.options || !list.every(option => isUuid(option?.id) && clip(option.name))) return null
    field.options = unique(list, option => option.id).map(option => ({ id: option.id, name: clip(option.name), color: OPTION_COLORS.includes(option.color) ? option.color : 'gray' }))
  }
  if (type === 'text' && raw.multiline === true) field.multiline = true
  if (type === 'currency') field.currency = (CURRENCIES as readonly unknown[]).includes(raw.currency) ? raw.currency : 'EUR'
  if (type === 'relation') field.rootPageId = isUuid(raw.rootPageId) ? raw.rootPageId : null
  if (type === 'rowRelation') {
    if (!isUuid(raw.targetDatabaseId)) return null
    field.targetDatabaseId = raw.targetDatabaseId
  }
  if (type === 'lookup') {
    if (!isUuid(raw.lookup?.relationFieldId) || !isUuid(raw.lookup?.sourceFieldId)) return null
    field.lookup = { relationFieldId: raw.lookup.relationFieldId, sourceFieldId: raw.lookup.sourceFieldId }
  }
  return field
}

/** A view received from a client, reduced to the fields that exist: null when invalid. */
export function sanitizeView(input: unknown, fields: Field[]): View | null {
  const raw = input as Partial<View> | null
  if (!raw || !isUuid(raw.id) || !VIEW_TYPES.includes(raw.type as View['type'])) return null
  const byId = new Map(fields.map(field => [field.id, field]))
  const conditions = Array.isArray(raw.filter?.conditions) ? raw.filter.conditions : []
  const sorts = Array.isArray(raw.sorts) ? raw.sorts : []
  if (conditions.length > LIMITS.conditions || sorts.length > LIMITS.sorts) return null
  const entries = <T>(value: Record<string, T> | undefined, keep: (item: T, field: Field) => boolean): Record<string, T> =>
    Object.fromEntries(Object.entries(value ?? {}).filter(([id, item]) => byId.has(id) && keep(item, byId.get(id)!)))
  return {
    id: raw.id,
    name: clip(raw.name),
    type: raw.type as View['type'],
    filter: {
      match: raw.filter?.match === 'any' ? 'any' : 'all',
      conditions: conditions.filter(item => isUuid(item?.id) && byId.has(item.fieldId) && OPERATORS[byId.get(item.fieldId)!.type].includes(item.operator)).map(item => ({
        id: item.id, fieldId: item.fieldId, operator: item.operator, value: conditionValue(item.value, byId.get(item.fieldId)!.type),
      })),
    },
    sorts: unique(sorts.filter(item => byId.has(item?.fieldId)).map(item => ({ fieldId: item.fieldId, direction: item.direction === 'desc' ? 'desc' as const : 'asc' as const })), item => item.fieldId),
    hidden: Array.isArray(raw.hidden) ? [...new Set(raw.hidden)].filter(id => byId.has(id) && id !== fields[0]?.id) : [],
    widths: entries(raw.widths, width => typeof width === 'number' && width >= 60 && width <= 1200),
    summaries: entries(raw.summaries, (summary, field) => SUMMARIES.includes(summary) && (summary === 'count' || field.type === 'number' || field.type === 'currency')),
  }
}

function conditionValue(value: unknown, type: FieldType): CellValue | null {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') return cleanText(value, 500)
  if (Array.isArray(value)) return value.filter(isUuid).slice(0, type === 'rowRelation' ? LIMITS.rowRelations : LIMITS.relations)
  return null
}

export const newView = (id: string, name: string, type: View['type']): View => ({
  id, name, type, filter: { match: 'all', conditions: [] }, sorts: [], hidden: [], widths: {}, summaries: {},
})

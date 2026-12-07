import type { InjectionKey, Ref } from 'vue'
import type { FileInfo } from '~/composables/useTeamDatabase'
import { type CellValue, type Field, type FieldType, type Filter, type Labels, type LookupSource, type Row, type RowLink, type RowValues, rowValueText, valueText, type View } from '@folio/db/model'

export const FIELD_ICONS: Record<FieldType, string> = {
  text: 'i-lucide-type', number: 'i-lucide-hash', currency: 'i-lucide-banknote', date: 'i-lucide-calendar', select: 'i-lucide-circle-dot', multiSelect: 'i-lucide-tags',
  checkbox: 'i-lucide-square-check', url: 'i-lucide-link', file: 'i-lucide-paperclip', image: 'i-lucide-image', relation: 'i-lucide-file-symlink', rowRelation: 'i-lucide-link-2', lookup: 'i-lucide-list-filter',
}
/** Files that the file fields of the database show, for the values below the view. */
export const DATABASE_FILES: InjectionKey<Ref<FileInfo[]>> = Symbol('database-files')
export const DATABASE_ROW_LINKS: InjectionKey<Ref<Map<string, RowLink>>> = Symbol('database-row-links')
export const DATABASE_LOOKUP_SOURCES: InjectionKey<Ref<Record<string, LookupSource>>> = Symbol('database-lookup-sources')
export const VIEW_ICONS: Record<View['type'], string> = { table: 'i-lucide-table', list: 'i-lucide-list' }

/** How values read in the language of the interface. `files`: names of the files that file fields show. */
export function useValueFormat(files?: () => { id: string, filename: string }[] | undefined, linkedRows?: () => Map<string, RowLink>, lookupSources?: () => Record<string, LookupSource> | undefined) {
  const { locale, t } = useI18n()
  const { byId } = usePages()
  const date = (iso: string) => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
  const number = (field: Field, value: number) => new Intl.NumberFormat(locale.value, field.type === 'currency'
    ? { style: 'currency', currency: field.currency ?? 'EUR', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }
    : { maximumFractionDigits: 6 }).format(value)
  const labels = computed<Labels>(() => {
    const names = new Map((files?.() ?? []).map(file => [file.id, file.filename]))
    return {
      pageTitle: (id: string) => { const page = byId.value.get(id); return page && (page.title || t('page.untitled')) },
      rowTitle: (id: string) => { const row = linkedRows?.().get(id); return row && (row.title || t('database.row.untitled')) },
      fileName: (id: string) => names.get(id),
      lookupField: (id: string) => lookupSources?.()?.[id]?.field,
      locale: locale.value,
    }
  })
  const text = (field: Field, value: CellValue | undefined): string => {
    if (value === undefined) return ''
    if (field.type === 'date') return date(value as string)
    if (field.type === 'number' || field.type === 'currency') return number(field, value as number)
    return valueText(field, value, labels.value)
  }
  return { date, number, text, labels }
}

/** Values a new row takes so that it fits the filter it is created under. */
export function valuesFromFilter(fields: Field[], filter: Filter): RowValues {
  const values: RowValues = {}
  if (filter.match === 'any' && filter.conditions.length > 1) return values
  for (const { fieldId, operator, value } of filter.conditions) {
    const field = fields.find(item => item.id === fieldId)
    if (!field || field.type === 'lookup' || value === null || value === undefined || value === '') continue
    if (operator === 'is' && field.type !== 'text' && field.type !== 'url') { if (value !== false) values[fieldId] = value }
    else if (operator === 'contains' && (field.type === 'multiSelect' || field.type === 'relation' || field.type === 'rowRelation')) values[fieldId] = Array.isArray(value) ? value : [String(value)]
  }
  return values
}

const csvCell = (text: string) => (/[",;\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)
/** Readable by spreadsheets: UTF-8 with its mark, one line per row. */
export function toCsv(fields: Field[], rows: Pick<Row, 'values' | 'lookups'>[], labels: Labels): string {
  const lines = [fields.map(field => field.name), ...rows.map(row => fields.map(field => rowValueText(field, row, labels)))]
  return `\uFEFF${lines.map(line => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}
/** The same as a Markdown table. */
export function toMarkdownTable(fields: Field[], rows: Pick<Row, 'values' | 'lookups'>[], labels: Labels): string {
  const cell = (text: string) => text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
  const line = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`
  return [line(fields.map(field => field.name)), line(fields.map(() => '---')), ...rows.map(row => line(fields.map(field => rowValueText(field, row, labels))))].join('\n')
}

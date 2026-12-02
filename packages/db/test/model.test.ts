import { describe, expect, it } from 'vitest'
import { convertValue, type Field, isFileField, keepsValue, newView, normalizeValue, parseNumber, queryRows, type Row, sanitizeField, sanitizeView, summarize } from '../src/model.ts'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const field = (n: number, type: Field['type'], extra: Partial<Field> = {}): Field => ({ id: id(n), name: type, type, ...extra })
const options = [{ id: id(101), name: 'À faire', color: 'purple' as const }, { id: id(102), name: 'En cours', color: 'blue' as const }, { id: id(103), name: 'Terminé', color: 'green' as const }]
const name = field(1, 'text')
const budget = field(2, 'currency', { currency: 'EUR' })
const due = field(3, 'date')
const status = field(4, 'select', { options })
const tags = field(5, 'multiSelect', { options })
const done = field(6, 'checkbox')
const site = field(7, 'url')
const client = field(8, 'relation')
const fields = [name, budget, due, status, tags, done, site, client]
const rows: Row[] = [
  { id: id(201), position: 1, values: { [name.id]: 'Élagage', [budget.id]: 10, [due.id]: '2026-12-12', [status.id]: id(103), [tags.id]: [id(101)], [done.id]: true } },
  { id: id(202), position: 2, values: { [name.id]: 'audit 10', [budget.id]: 2.5, [due.id]: '2026-01-05', [status.id]: id(101), [client.id]: [id(301)] } },
  { id: id(203), position: 3, values: { [name.id]: 'Audit 2', [status.id]: id(102), [tags.id]: [id(102), id(103)] } },
]
const names = (found: Row[]) => found.map(row => row.values[name.id])
const condition = (f: Field, operator: never | string, value?: unknown) => ({ id: id(900), fieldId: f.id, operator, value }) as never
const filtered = (...conditions: never[]) => names(queryRows(fields, rows, { filter: { match: 'all', conditions } }))

describe('values', () => {
  it('are stored in one form, or refused', () => {
    expect(normalizeValue(name, 'a\u0000b')).toBe('ab')
    expect(normalizeValue(name, 3)).toBeUndefined()
    expect(normalizeValue(budget, 1.5)).toBe(1.5)
    for (const bad of ['1', Number.NaN, Infinity, 1e20]) expect(normalizeValue(budget, bad)).toBeUndefined()
    expect(normalizeValue(due, '2026-02-30')).toBeUndefined()
    expect(normalizeValue(site, 'example.com')).toBe('https://example.com/')
    expect(normalizeValue(site, 'javascript:alert(1)')).toBeUndefined()
    expect(normalizeValue(status, id(101))).toBe(id(101))
    expect(normalizeValue(status, id(999))).toBeUndefined()
    expect(normalizeValue(tags, [id(101), id(101)])).toEqual([id(101)])
    expect(normalizeValue(tags, [])).toBeNull()
    expect(normalizeValue(client, ['x'])).toBeUndefined()
    expect(normalizeValue(done, false)).toBeNull()
    for (const f of fields) expect(normalizeValue(f, '')).toBeNull()
  })
  it('numbers are read as they are typed', () => {
    for (const [text, value] of [['12 750 €', 12750], ['1 234,5', 1234.5], ['1 234,50 €', 1234.5], ['1,234.50', 1234.5], ['1.234,50', 1234.5], ['-3,2', -3.2], ['1.234.567', 1234567], ['0.5', 0.5], ['abc', null], ['', null]] as const) {
      expect(parseNumber(text), text).toBe(value)
    }
  })
  it('follow a change of type', () => {
    expect(convertValue('1 200,5 €', name, budget)).toBe(1200.5)
    expect(convertValue(12, budget, name)).toBe('12')
    expect(convertValue('terminé', name, status)).toBe(id(103))
    expect(convertValue(id(101), status, name)).toBe('À faire')
    expect(convertValue(id(101), status, tags)).toEqual([id(101)])
    expect(convertValue([id(102), id(103)], tags, status)).toBe(id(102))
    expect(convertValue('2026-12-12', due, name)).toBe('2026-12-12')
    expect(convertValue('pas une date', name, due)).toBeNull()
    expect(convertValue('oui', name, done)).toBe(true)
    expect(convertValue([id(301)], client, name)).toBeNull()
  })
  it('of files and images are ids of files, twenty at most', () => {
    const attached = field(9, 'file')
    const pictures = field(10, 'image')
    expect([attached, pictures, name].map(isFileField)).toEqual([true, true, false])
    expect(normalizeValue(attached, [id(1), id(1), id(2)])).toEqual([id(1), id(2)])
    expect(normalizeValue(pictures, [])).toBeNull()
    for (const bad of [id(1), ['a.png'], Array.from({ length: 21 }, (_, n) => id(n))]) expect(normalizeValue(attached, bad)).toBeUndefined()
    // Between files and images they stay; anywhere else they would be lost.
    expect(convertValue([id(1)], pictures, attached)).toEqual([id(1)])
    expect(convertValue([id(1)], attached, name)).toBeNull()
    expect(convertValue('a', name, attached)).toBeNull()
    expect(keepsValue([id(1)], [id(1)], attached, pictures)).toBe(true)
    expect(keepsValue([id(1)], undefined, attached, name)).toBe(false)
    // Their names are what reads outside of the app; the search leaves them out.
    const labels = { fileName: (key: string) => (key === id(1) ? 'devis.pdf' : undefined) }
    expect(queryRows([name, attached], [{ id: id(1), position: 1, values: { [attached.id]: [id(1), id(2)] } }], { search: 'devis' }, labels)).toHaveLength(1)
    expect(names(queryRows([name, attached], [{ id: id(1), position: 1, values: { [name.id]: 'a', [attached.id]: [id(1)] } }, { id: id(2), position: 2, values: { [name.id]: 'b' } }], { filter: { match: 'all', conditions: [condition(attached, 'empty')] } }))).toEqual(['b'])
  })
})

describe('query', () => {
  it('filters by type', () => {
    expect(filtered(condition(name, 'contains', 'AUDIT'))).toEqual(['audit 10', 'Audit 2'])
    expect(filtered(condition(name, 'contains', 'elag'))).toEqual(['Élagage'])
    expect(filtered(condition(name, 'is', 'elagage'))).toEqual(['Élagage'])
    expect(filtered(condition(budget, 'gte', 2.5))).toEqual(['Élagage', 'audit 10'])
    expect(filtered(condition(budget, 'isNot', 10))).toEqual(['audit 10', 'Audit 2'])
    expect(filtered(condition(budget, 'empty'))).toEqual(['Audit 2'])
    expect(filtered(condition(due, 'lt', '2026-06-01'))).toEqual(['audit 10'])
    expect(filtered(condition(status, 'is', id(102)))).toEqual(['Audit 2'])
    expect(filtered(condition(tags, 'contains', id(103)))).toEqual(['Audit 2'])
    expect(filtered(condition(tags, 'notContains', id(103)))).toEqual(['Élagage', 'audit 10'])
    expect(filtered(condition(done, 'is', false))).toEqual(['audit 10', 'Audit 2'])
    expect(filtered(condition(client, 'contains', [id(301)]))).toEqual(['audit 10'])
    expect(filtered(condition(name, 'contains', ''))).toHaveLength(3)
    expect(names(queryRows(fields, rows, { filter: { match: 'any', conditions: [condition(status, 'is', id(102)), condition(budget, 'is', 10)] } }))).toEqual(['Élagage', 'Audit 2'])
  })
  it('sorts naturally, options in their order, empty values last', () => {
    const sorted = (f: Field, direction: 'asc' | 'desc') => names(queryRows(fields, rows, { sorts: [{ fieldId: f.id, direction }] }))
    expect(sorted(name, 'asc')).toEqual(['Audit 2', 'audit 10', 'Élagage'])
    expect(sorted(budget, 'asc')).toEqual(['audit 10', 'Élagage', 'Audit 2'])
    expect(sorted(budget, 'desc')).toEqual(['Élagage', 'audit 10', 'Audit 2'])
    expect(sorted(status, 'asc')).toEqual(['audit 10', 'Audit 2', 'Élagage'])
    expect(sorted(due, 'desc')).toEqual(['Élagage', 'audit 10', 'Audit 2'])
    expect(names(queryRows(fields, rows, {}))).toHaveLength(3)
  })
  it('searches what is displayed', () => {
    const labels = { pageTitle: () => 'Atelier Durand' }
    expect(names(queryRows(fields, rows, { search: 'durand' }, labels))).toEqual(['audit 10'])
    expect(names(queryRows(fields, rows, { search: 'termine elag' }, labels))).toEqual(['Élagage'])
  })
  it('sums without rounding noise', () => {
    const cents = [0.1, 0.2].map((value, i) => ({ id: id(400 + i), position: i, values: { [budget.id]: value } }))
    expect(summarize(budget, cents, 'sum')).toBe(0.3)
    expect(summarize(budget, rows, 'average')).toBe(6.25)
    expect(summarize(budget, rows, 'count')).toBe(2)
    expect(summarize(budget, [], 'max')).toBeNull()
  })
})

it('tells when a change of type loses something', () => {
  const text = { id: id(600), name: 'T', type: 'text' } as Field
  const of = (type: Field['type'], names: string[] = []): Field => ({ ...text, type, ...(type === 'select' || type === 'multiSelect' ? { options: names.map((name, i) => ({ id: id(610 + i), name, color: 'gray' })) } : {}) })
  const kept = (from: Field, to: Field, before: Parameters<typeof keepsValue>[0]) => keepsValue(before, convertValue(before, from, to) ?? undefined, from, to)
  expect(kept(text, of('number'), '1 234,50 €')).toBe(true)
  expect(kept(text, of('currency'), '12 EUR')).toBe(true)
  expect(kept(text, of('number'), '12 pommes')).toBe(false)
  expect(kept(text, of('date'), '2026-12-12')).toBe(true)
  expect(kept(text, of('date'), 'demain')).toBe(false)
  expect(kept(text, of('checkbox'), 'non')).toBe(false)
  expect(kept(text, of('relation'), 'x')).toBe(false)
  expect(kept(text, of('multiSelect', ['web', 'print']), 'Print, web')).toBe(true)
  expect(kept(text, of('multiSelect', ['web']), 'web, print')).toBe(false)
  expect(kept(of('multiSelect', ['a', 'b']), of('select', ['a', 'b']), [id(610)])).toBe(true)
  expect(kept(of('multiSelect', ['a', 'b']), of('select', ['a', 'b']), [id(610), id(611)])).toBe(false)
  expect(kept(of('date'), text, '2026-12-12')).toBe(true)
  for (const empty of [undefined, '', false, []]) expect(kept(text, of('relation'), empty)).toBe(true)
})

describe('definitions received from a client', () => {
  it('fields', () => {
    expect(sanitizeField({ id: id(1), name: ' Prix ', type: 'currency', currency: 'XXX', evil: 1 })).toEqual({ id: id(1), name: 'Prix', type: 'currency', currency: 'EUR' })
    expect(sanitizeField({ id: id(1), name: 'Notes', type: 'text', multiline: true })).toEqual({ id: id(1), name: 'Notes', type: 'text', multiline: true })
    for (const raw of [{ type: 'text', multiline: 'yes' }, { type: 'number', multiline: true }]) expect(sanitizeField({ id: id(1), name: 'x', ...raw })).not.toHaveProperty('multiline')
    for (const bad of [null, {}, { id: 'x', type: 'text' }, { id: id(1), type: 'nope' }, { id: id(1), type: 'select', options: [{ id: 'x', name: 'a' }] }, { id: id(1), type: 'select', options: [null] }]) expect(sanitizeField(bad)).toBeNull()
  })
  it('views only keep what exists', () => {
    const view = sanitizeView({ ...newView(id(50), 'Vue', 'table'), hidden: [name.id, budget.id, id(999)], widths: { [name.id]: 200, [budget.id]: 5 }, summaries: { [budget.id]: 'sum', [name.id]: 'sum' },
      sorts: [{ fieldId: id(999), direction: 'asc' }, { fieldId: due.id, direction: 'up' }], filter: { match: 'x', conditions: [condition(name, 'gt', 1), condition(name, 'contains', 'a'), null as never] } } as never, fields)!
    expect(view).toMatchObject({ hidden: [budget.id], widths: { [name.id]: 200 }, summaries: { [budget.id]: 'sum' }, sorts: [{ fieldId: due.id, direction: 'asc' }], filter: { match: 'all', conditions: [{ operator: 'contains', value: 'a' }] } })
    for (const bad of [null, {}, { id: id(1), type: 'board' }]) expect(sanitizeView(bad, fields)).toBeNull()
  })
})

import { afterAll, beforeAll, expect, inject, it } from 'vitest'
import { createDatabase } from '../../packages/db/src/index.ts'
import { LIMITS } from '../../packages/db/src/model.ts'
import { createStorage, storageConfigFromEnv } from '../../packages/storage/src/index.ts'
import { airtable, type AirtableBase } from '../../scripts/airtable/client.ts'
import { importId, planImport } from '../../scripts/airtable/plan.ts'
import { resolveAttachmentSizes, writeImport } from '../../scripts/airtable/write.ts'
import { ApiClient } from '../support/client.ts'

const database = createDatabase(inject('databaseUrl'))
let owner: ApiClient
let storage: ReturnType<typeof createStorage>
beforeAll(async () => {
  process.loadEnvFile('.env')
  storage = createStorage({ ...storageConfigFromEnv(), bucket: 'folio-test' })
  owner = await ApiClient.register(inject('baseUrl'), 'airtable')
})
afterAll(() => database.close())

const id = (prefix: string, n: number) => prefix + String(n).padStart(14, '0')
const app = id('app', 1)
const invoices = id('tbl', 1)
const companies = id('tbl', 2)
const invoice = id('rec', 1)
const company = id('rec', 2)
const amount = id('fld', 1)
const code = id('fld', 2)
const linkedCompany = id('fld', 3)
const linkedInvoices = id('fld', 4)
const lookedUp = id('fld', 5)
const file = id('fld', 6)
const name = id('fld', 7)
const invoiceNumber = id('fld', 8)
const attachment = id('att', 1)
const expiredUrl = 'https://files.airtableusercontent.com/expired'
const freshUrl = 'https://files.airtableusercontent.com/fresh'
const body = 'Test PDF bytes'
const fileValue = { id: attachment, filename: 'invoice.pdf', type: 'application/pdf', size: body.length, url: expiredUrl }
const timestamp = '2026-10-12T09:10:00.000Z'

const fixture = (): AirtableBase => ({ id: app, name: 'Gestion de test', tables: [
  {
    id: invoices, name: 'Factures', primaryFieldId: invoiceNumber, views: [{ id: id('viw', 1), name: 'Impayées', type: 'grid' }],
    fields: [
      { id: invoiceNumber, name: 'Référence', type: 'formula', options: { result: { type: 'singleLineText' } } },
      { id: lookedUp, name: 'SIRET', type: 'multipleLookupValues', options: { recordLinkFieldId: linkedCompany, fieldIdInLinkedTable: code } },
      { id: linkedCompany, name: 'Entreprise', type: 'multipleRecordLinks', options: { linkedTableId: companies } },
      { id: amount, name: 'Total', type: 'rollup', options: { result: { type: 'currency', options: { symbol: '€' } } } },
      { id: file, name: 'PDF', type: 'multipleAttachments' },
    ],
    records: [{ id: invoice, createdTime: timestamp, fields: { [invoiceNumber]: 'F-001', [linkedCompany]: [company], [amount]: 123.45, [file]: [fileValue] } }],
  },
  {
    id: companies, name: 'Entreprises', primaryFieldId: name, views: [],
    fields: [
      { id: name, name: 'Nom', type: 'singleLineText' },
      { id: code, name: 'SIRET', type: 'singleLineText' },
      { id: linkedInvoices, name: 'Factures', type: 'multipleRecordLinks', options: { linkedTableId: invoices } },
    ],
    records: [{ id: company, createdTime: timestamp, fields: { [name]: 'Atelier', [code]: '00123456789012', [linkedInvoices]: [invoice] } }],
  },
] })

it('reads pages from Airtable and reports invalid values without writing in Folio', async () => {
  const source = fixture()
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test')
    if (url.pathname === '/v0/meta/bases') return Response.json({ bases: [{ id: app, name: source.name }] })
    if (url.pathname === `/v0/meta/bases/${app}/tables`) return Response.json({ tables: source.tables.map(({ records: _records, ...schema }) => schema) })
    expect(url.searchParams.get('returnFieldsByFieldId')).toBe('true')
    if (url.pathname.endsWith(invoices) && !url.searchParams.has('offset')) return Response.json({ records: [], offset: 'next' })
    if (url.pathname.endsWith(invoices)) expect(url.searchParams.get('offset')).toBe('next')
    return Response.json({ records: source.tables.find(table => url.pathname.endsWith(table.id))?.records })
  }
  const client = airtable('test', request)
  const base = await client.read(source.name)
  expect(base).toEqual(source)
  const records = base.tables[0]!.records
  records[0]!.fields[invoiceNumber] = 'x'.repeat(LIMITS.text + 1)
  records[0]!.fields[linkedCompany] = [id('rec', 99)]
  const plan = planImport(base, owner.team.id)
  expect(plan.report).toMatchObject({ rows: 2, attachments: { files: 1, bytes: body.length } })
  expect(plan.problems).toEqual([expect.stringContaining('value does not fit'), expect.stringContaining('missing linked record')])
  expect(JSON.stringify(plan.report)).not.toContain(expiredUrl)
  await expect(writeImport(plan, { database, storage, teamId: owner.team.id, userId: owner.user.id }, client)).rejects.toThrow('Import blocked')
  await expect(database.withTeam(owner.team.id, ({ pages }) => pages.get(plan.pageId))).rejects.toThrow('not_found')
})

it('retries an interrupted attachment, imports both directions and keeps edits on rerun', async () => {
  const source = fixture()
  const { size: _size, ...withoutSize } = fileValue
  const sourceRow = source.tables[0]!.records[0]!
  const note = id('fld', 9)
  const website = id('fld', 10)
  const longText = 'x'.repeat(59_804)
  source.tables[0]!.fields.push({ id: note, name: 'Notes', type: 'singleLineText' }, { id: website, name: 'Site', type: 'url' })
  sourceRow.fields[file] = [withoutSize]
  sourceRow.fields[note] = longText
  sourceRow.fields[website] = 'git@github.com:example/repo.git'
  const plan = planImport(source, owner.team.id)
  expect(plan.problems).toEqual([])
  expect(plan.report.attachments.unknownSizes).toBe(1)
  expect(plan.report.urlFallbacks).toEqual([{ table: 'Factures', field: 'Site', textField: 'Site (texte Airtable)', cells: 1 }])
  const targetId = (...parts: string[]) => importId(owner.team.id, app, ...parts)
  const destination = { database, storage, teamId: owner.team.id, userId: owner.user.id }
  const attachmentId = targetId('file', invoices, attachment)
  let downloads = 0
  let fail = true
  const request: typeof fetch = async (input, init) => {
    const url = String(input)
    if (url === expiredUrl) return new Response(null, { status: 403 })
    if (url === freshUrl) return new Response(null, { status: 302, headers: { location: '/file' } })
    if (url === 'https://files.airtableusercontent.com/file') {
      expect(new Headers(init?.headers).has('authorization')).toBe(false)
      if (init?.method === 'HEAD') return new Response(null, { headers: { 'content-length': String(body.length) } })
      downloads++
      return fail ? new Response(body.slice(1)) : new Response(body, { headers: { 'content-length': String(body.length) } })
    }
    return Response.json({ id: invoice, fields: { [file]: [{ ...fileValue, url: freshUrl }] } })
  }
  const client = airtable('secret', request)
  await resolveAttachmentSizes(plan, client, request)
  expect(plan.report.attachments).toEqual({ files: 1, bytes: body.length, unknownSizes: 0 })
  await expect(writeImport(plan, destination, client, undefined, request)).rejects.toThrow('Attachment import interrupted')
  expect((await database.withTeam(owner.team.id, ({ files }) => files.get(attachmentId))).uploadedAt).toBeNull()
  const read = () => database.withTeam(owner.team.id, ({ databases }) => databases.get(targetId('database', invoices)))
  expect((await read()).rows).toEqual([])

  fail = false
  await expect(writeImport(plan, destination, client, undefined, request)).resolves.toMatchObject({ inserted: 2, existing: 0, attachmentsConfirmed: 1 })
  const imported = await read()
  expect(imported.fields.map(field => field.name)).toEqual(['Référence', 'SIRET', 'Entreprise', 'Total', 'PDF', 'Notes', 'Site', 'Site (texte Airtable)'])
  expect(imported.fields[3]).toMatchObject({ type: 'currency', currency: 'EUR' })
  expect(await database.withTeam(owner.team.id, ({ pages }) => pages.contentJson(imported.pageId))).toMatchObject({
    content: [{ type: 'database', attrs: { id: targetId('block', invoices), databaseId: imported.id } }],
  })
  expect(imported.rows[0]).toMatchObject({
    values: { [targetId('field', amount)]: 123.45, [targetId('field', file)]: [attachmentId], [targetId('field', linkedCompany)]: [targetId('row', companies, company)] },
    lookups: { [targetId('field', lookedUp)]: ['00123456789012'] },
  })
  expect(imported.rows[0]!.values[targetId('field', note)]).toBe(longText)
  expect(imported.rows[0]!.values[targetId('url-text', website)]).toBe(sourceRow.fields[website])
  expect(imported.rows[0]!.values[targetId('field', website)]).toBeUndefined()
  const reverse = await database.withTeam(owner.team.id, ({ databases }) => databases.get(targetId('database', companies)))
  expect(reverse.rows[0]!.values[targetId('field', linkedInvoices)]).toEqual([targetId('row', invoices, invoice)])
  const fileRow = await database.withTeam(owner.team.id, ({ files }) => files.getUploaded(attachmentId))
  expect((await storage.read(owner.team.id, fileRow.s3Key)).toString()).toBe(body)
  const databaseId = targetId('database', invoices)
  await database.withTeam(owner.team.id, ({ databases }) => databases.updateRow(databaseId, targetId('row', invoices, invoice), { [targetId('field', invoiceNumber)]: 'Modifié dans Folio' }))
  await expect(writeImport(plan, destination, client, undefined, request)).resolves.toMatchObject({ inserted: 0, existing: 2, attachmentsConfirmed: 0 })
  expect((await read()).rows[0]!.values[targetId('field', invoiceNumber)]).toBe('Modifié dans Folio')
  expect(downloads).toBe(2)
})

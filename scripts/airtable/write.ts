import { Readable } from 'node:stream'
import type { Database, TeamScope } from '../../packages/db/src/index.ts'
import type { Field } from '../../packages/db/src/model.ts'
import { contentFromJson } from '../../packages/editor/src/ydoc.ts'
import { fileKey, type Storage } from '../../packages/storage/src/index.ts'
import { type AirtableClient, attachmentUrl } from './client.ts'
import { findAttachment, type ImportAttachment, type ImportPlan, validAttachmentSize } from './plan.ts'

interface Destination { database: Database, storage: Storage, teamId: string, userId: string, parentId?: string }
type ImportTable = ImportPlan['tables'][number]
const batches = function* <T>(items: T[], size: number) {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size)
}

function checkFields(table: ImportTable, fields: Field[]) {
  const known = new Map(fields.map(field => [field.id, field]))
  if (fields[0]?.id !== table.fields[0]?.id) throw new Error(`${table.title}: the title field in Folio has changed`)
  for (const field of table.fields) {
    const stored = known.get(field.id)
    if (stored?.type !== field.type || stored.currency !== field.currency || stored.targetDatabaseId !== field.targetDatabaseId
      || stored.lookup?.relationFieldId !== field.lookup?.relationFieldId || stored.lookup?.sourceFieldId !== field.lookup?.sourceFieldId
      || field.options?.some(option => !stored.options?.some(existing => existing.id === option.id))) {
      throw new Error(`${table.title} / ${field.name}: source and destination field definitions differ`)
    }
  }
}

async function prepare(scope: TeamScope, plan: ImportPlan, destination: Destination) {
  const { pages, databases } = scope
  const root = await pages.create({
    id: plan.pageId, title: plan.title, icon: 'database', createdBy: destination.userId, parentId: destination.parentId, ...contentFromJson(),
  })
  if (destination.parentId && root.parentId !== destination.parentId) throw new Error('This Airtable base already has an import in a different Folio page')
  const existing = new Map((await databases.list()).map(database => [database.id, database.pageId]))
  const created: ImportTable[] = []
  for (const table of plan.tables) {
    const page = await pages.create({
      id: table.pageId, title: table.title, icon: 'table', createdBy: destination.userId, parentId: root.id,
      ...contentFromJson({ type: 'doc', content: [{ type: 'database', attrs: { id: table.blockId, databaseId: table.databaseId, label: table.title } }] }),
    })
    if (existing.has(table.databaseId)) {
      if (existing.get(table.databaseId) !== page.id) throw new Error(`${table.title}: the imported database has moved to a different Folio page`)
      continue
    }
    await databases.create({ id: table.databaseId, pageId: page.id, title: table.title, fields: table.fields.filter(field => field.type !== 'rowRelation' && field.type !== 'lookup'), views: [table.view] })
    created.push(table)
  }
  // Every table exists before its relations are added, including reciprocal links.
  for (const type of ['rowRelation', 'lookup'] as const) {
    for (const table of created) {
      const sourceOrder = type === 'rowRelation' ? table.fields.filter(field => field.type !== 'lookup') : table.fields
      for (const [index, field] of sourceOrder.entries()) {
        if (field.type === type) await databases.putField(table.databaseId, field, index)
      }
    }
  }
  return root
}

async function* sizedBody(body: ReadableStream<Uint8Array>, size: number) {
  const reader = body.getReader()
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > size) throw new Error('download is larger than Airtable metadata')
      yield value
    }
    if (length !== size) throw new Error('download is shorter than Airtable metadata')
  }
  finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

async function requestAttachment(file: ImportAttachment, baseId: string, client: AirtableClient, request: typeof fetch, method = 'GET', range?: string) {
  const get = async (initial: URL) => {
    let url = initial
    const signal = AbortSignal.timeout(300_000)
    for (let hop = 0; hop <= 3; hop++) {
      let response: Response
      try { response = await request(url, { method, signal, redirect: 'manual', headers: { 'Accept-Encoding': 'identity', ...(range ? { Range: range } : {}) } }) }
      catch { throw new Error('could not download from Airtable') }
      if (![301, 302, 303, 307, 308].includes(response.status)) return response
      await response.body?.cancel()
      const location = response.headers.get('location')
      const redirected = location ? URL.parse(location, url) : null
      const allowed = attachmentUrl(redirected?.href)
      if (!allowed) throw new Error('Airtable redirected the download to an unsupported address')
      url = allowed
    }
    throw new Error('Airtable returned too many attachment redirects')
  }
  let response = await get(file.url)
  if ([401, 403, 404].includes(response.status)) {
    await response.body?.cancel()
    const row = await client.record(baseId, file.tableId, file.recordId)
    const url = findAttachment(row.fields[file.fieldId], file.sourceId)
    if (!url) throw new Error('attachment no longer exists in Airtable')
    file.url = url
    response = await get(file.url)
  }
  return response
}

async function download(file: ImportAttachment, baseId: string, client: AirtableClient, request: typeof fetch) {
  const response = await requestAttachment(file, baseId, client, request)
  const length = response.headers.get('content-length')
  const encoded = response.headers.get('content-encoding')
  if (!response.ok || !response.body || ((!encoded || encoded === 'identity') && length !== null && Number(length) !== file.size)) {
    await response.body?.cancel()
    throw new Error(`invalid download (HTTP ${response.status} or unexpected size)`)
  }
  return response.body
}

/** Old Airtable attachments can omit size in the API. Read it from headers before deciding whether to import. */
export async function resolveAttachmentSizes(plan: ImportPlan, client: AirtableClient, request: typeof fetch = fetch) {
  async function sizeFrom(file: ImportAttachment, method: 'HEAD' | 'GET') {
    const response = await requestAttachment(file, plan.id, client, request, method, method === 'GET' ? 'bytes=0-0' : undefined)
    try {
      if (!response.ok) return null
      const length = response.status === 206
        ? /^bytes 0-0\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1]
        : response.headers.get('content-length')
      const encoding = response.headers.get('content-encoding')
      return length && (!encoding || encoding === 'identity') && /^\d+$/.test(length) ? Number(length) : null
    }
    finally { await response.body?.cancel() }
  }
  const missing = plan.files.filter(file => file.size === null)
  for (const batch of batches(missing, 4)) {
    await Promise.all(batch.map(async (file) => {
      const size = await sizeFrom(file, 'HEAD').catch(() => null) ?? await sizeFrom(file, 'GET').catch(() => null)
      if (!validAttachmentSize(file.mime, size)) {
        plan.problems.push(`${file.tableId} / ${file.recordId} / ${file.sourceId}: attachment size could not be verified or exceeds Folio limits`)
        return
      }
      file.size = size
      plan.report.attachments.bytes += size
      plan.report.attachments.unknownSizes--
    }))
  }
}

async function copyFile(file: ImportAttachment, baseId: string, destination: Destination, client: AirtableClient, request: typeof fetch): Promise<boolean> {
  const { database, storage, teamId } = destination
  const { size } = file
  if (size === null) throw new Error('attachment size has not been verified')
  const s3Key = fileKey(teamId, file.id)
  const row = await database.withTeam(teamId, ({ files }) => files.create({
    id: file.id, pageId: file.pageId, s3Key, filename: file.filename, mime: file.mime, size,
  }, true))
  if (row.s3Key !== s3Key || row.pageId !== file.pageId || row.size !== size || row.mime !== file.mime) throw new Error('the existing Folio attachment has different metadata')
  if (row.uploadedAt) return false
  const complete = async () => {
    const object = await storage.stat(teamId, s3Key)
    return object?.size === size && object.mime === file.mime
  }
  if (!await complete()) {
    const stream = Readable.from(sizedBody(await download(file, baseId, client, request), size), { objectMode: false })
    try { await storage.putStream(teamId, s3Key, stream, file.mime, size) }
    catch { throw new Error('could not store the file in Folio or verify the downloaded size') }
  }
  if (!await complete()) throw new Error('could not verify the file stored by Folio')
  await database.withTeam(teamId, ({ files }) => files.confirm(file.id))
  return true
}

export async function writeImport(plan: ImportPlan, destination: Destination, client: AirtableClient, progress: (message: string) => void = () => {}, request: typeof fetch = fetch) {
  if (plan.problems.length || plan.report.attachments.unknownSizes) throw new Error('Import blocked. Review the problems listed in the preview.')
  const { database, teamId } = destination
  const root = await database.withTeam(teamId, scope => prepare(scope, plan, destination))
  const pendingFiles = await database.withTeam(teamId, async ({ databases }) => {
    const pending = new Set<string>()
    for (const table of plan.tables) {
      const existing = new Set((await databases.rowLinks(table.databaseId)).map(row => row.id))
      const missing = table.rows.filter(row => !existing.has(row.id))
      if (!missing.length) continue
      checkFields(table, await databases.fields(table.databaseId))
      for (const field of table.fields.filter(field => field.type === 'file')) {
        for (const row of missing) for (const id of (row.values[field.id] as string[] | undefined) ?? []) pending.add(id)
      }
    }
    return plan.files.filter(file => pending.has(file.id))
  })

  let uploaded = 0
  let processed = 0
  if (pendingFiles.length) progress(`Copying or checking ${pendingFiles.length} attachments…`)
  for (const batch of batches(pendingFiles, 4)) {
    const results = await Promise.allSettled(batch.map(file => copyFile(file, plan.id, destination, client, request)))
    const errors = results.flatMap((result, index) => {
      if (result.status === 'fulfilled') {
        if (result.value) uploaded++
        return []
      }
      const file = batch[index]!
      const reason = result.reason instanceof Error ? result.reason.message.split('\n')[0] : 'copy failed'
      return [`${file.tableId} / ${file.recordId} / ${file.sourceId}: ${reason}`]
    })
    if (errors.length) throw new Error(`Attachment import interrupted. Retry the same command to resume.\n${errors.join('\n')}`)
    processed += batch.length
    if (processed % 100 === 0 || processed === pendingFiles.length) progress(`${processed}/${pendingFiles.length} attachments checked`)
  }

  const inserted = await database.withTeam(teamId, async ({ databases }) => {
    const added = new Map<string, Set<string>>()
    // Keep write locks in the same order if two imports run at the same time.
    const order = [...plan.tables].sort((a, b) => a.databaseId.localeCompare(b.databaseId))
    for (const table of order) {
      const ids = new Set<string>()
      for (const batch of batches(table.rows, 100)) {
        for (const id of await databases.insertRows(table.databaseId, batch)) ids.add(id)
      }
      if (ids.size) checkFields(table, await databases.fields(table.databaseId))
      added.set(table.databaseId, ids)
    }
    for (const table of order) {
      const ids = added.get(table.databaseId)!
      for (const row of table.rows) {
        if (ids.has(row.id) && Object.keys(row.links).length) await databases.updateRow(table.databaseId, row.id, row.links)
      }
    }
    return [...added.values()].reduce((count, ids) => count + ids.size, 0)
  })
  return { pageId: root.id, tables: plan.tables.length, inserted, existing: plan.report.rows - inserted, attachmentsConfirmed: uploaded }
}

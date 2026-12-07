import { setTimeout as sleep } from 'node:timers/promises'

export interface AirtableField { id: string, name: string, type: string, options?: Record<string, unknown> }
export interface AirtableTable { id: string, name: string, primaryFieldId: string, fields: AirtableField[], views: { id: string, name: string, type: string }[] }
export interface AirtableRecord { id: string, createdTime: string, fields: Record<string, unknown> }
export interface AirtableBase { id: string, name: string, tables: (AirtableTable & { records: AirtableRecord[] })[] }

const basePattern = /^app[\da-z]{14}$/i
const tablePattern = /^tbl[\da-z]{14}$/i
const recordPattern = /^rec[\da-z]{14}$/i

export function airtable(token: string, request: typeof fetch = fetch) {
  // All API calls share the same pacing, including requests to refresh expired attachment URLs.
  let queue = Promise.resolve()
  let nextCall = 0
  function get<T>(reference: string, query: Record<string, string> = {}): Promise<T> {
    const url = new URL(`https://api.airtable.com/v0/${reference}`)
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
    const run = queue.then(async () => {
      for (let attempt = 0; ; attempt++) {
        await sleep(Math.max(0, nextCall - Date.now()))
        nextCall = Date.now() + 220
        let response: Response
        try {
          response = await request(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(45_000) })
        }
        catch {
          if (attempt === 3) throw new Error(`Airtable request failed for ${reference}`)
          await sleep(1000 * 2 ** attempt)
          continue
        }
        if (response.ok) return await response.json() as T
        await response.body?.cancel()
        if (attempt === 3 || (response.status !== 429 && response.status < 500)) throw new Error(`Airtable returned HTTP ${response.status} for ${reference}`)
        const wait = Number(response.headers.get('retry-after'))
        await sleep(response.status === 429 ? Math.max(30_000, Number.isFinite(wait) ? wait * 1000 : 0) : 1000 * 2 ** attempt)
      }
    })
    queue = run.then(() => undefined, () => undefined)
    return run
  }
  async function* pages<T>(reference: string, key: 'bases' | 'records', query: Record<string, string> = {}) {
    const seen = new Set<string>()
    let offset: string | undefined
    do {
      const page: { offset?: string } & Record<typeof key, T[]> = await get(reference, { ...query, ...(offset ? { offset } : {}) })
      if (!Array.isArray(page[key])) throw new Error(`Unexpected Airtable response for ${reference}`)
      yield* page[key]
      offset = page.offset
      if (offset && seen.has(offset)) throw new Error(`Airtable returned a repeated cursor for ${reference}`)
      if (offset) seen.add(offset)
    } while (offset)
  }
  const recordPath = (base: string, table: string) => {
    if (!basePattern.test(base) || !tablePattern.test(table)) throw new Error('Invalid Airtable base or table ID')
    return `${base}/${table}`
  }
  return {
    async read(selector: string): Promise<AirtableBase> {
      const candidates = []
      for await (const base of pages<{ id: string, name: string }>('meta/bases', 'bases')) {
        if (base.id === selector) { candidates.push(base); break }
        if (base.name === selector) candidates.push(base)
      }
      if (candidates.length !== 1) throw new Error(candidates.length ? 'Several Airtable bases have this name. Use the base ID.' : 'Airtable base not found. Check the name or ID and token access.')
      const base = candidates[0]!
      if (!basePattern.test(base.id)) throw new Error('Invalid Airtable base ID')
      const { tables } = await get<{ tables: AirtableTable[] }>(`meta/bases/${base.id}/tables`)
      const result: AirtableBase = { ...base, tables: [] }
      for (const table of tables) {
        const records = []
        for await (const record of pages<AirtableRecord>(recordPath(base.id, table.id), 'records', { pageSize: '100', returnFieldsByFieldId: 'true' })) records.push(record)
        result.tables.push({ ...table, records })
      }
      return result
    },
    record(base: string, table: string, record: string) {
      if (!recordPattern.test(record)) throw new Error('Invalid Airtable record ID')
      return get<AirtableRecord>(`${recordPath(base, table)}/${record}`, { returnFieldsByFieldId: 'true' })
    },
  }
}

export type AirtableClient = ReturnType<typeof airtable>

/** Attachment URLs carry their own temporary credentials and are never logged. */
export function attachmentUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (url.hostname === 'airtableusercontent.com' || url.hostname.endsWith('.airtableusercontent.com')) ? url : null
  }
  catch { return null }
}

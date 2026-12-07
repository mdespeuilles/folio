import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { PageSummary, PublicShare, TeamScope } from '@folio/db'
import { type Field, type FieldOption, isFileField, queryRows, type RowValues } from '@folio/db/model'
import { type PublicPageRef, publicDocument, referencedDatabases, referencedFiles } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'
import type { H3Event } from 'h3'

const COOKIE_DAYS = 30
const cookieName = (share: PublicShare) => `folio-share-${share.id}`

/** Depends on the current password: changing it locks the page again for everyone. */
function accessSignature(share: PublicShare, expiresAt: number): string {
  const version = createHash('sha256').update(share.passwordHash ?? '').digest('hex')
  return createHmac('sha256', `share-access:${requiredEnv('NUXT_APP_SECRET')}`).update(`${share.id}.${expiresAt}.${version}`).digest('base64url')
}
export function grantAccess(event: H3Event, share: PublicShare) {
  const expiresAt = Date.now() + COOKIE_DAYS * 86_400_000
  setCookie(event, cookieName(share), `${expiresAt}.${accessSignature(share, expiresAt)}`, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: COOKIE_DAYS * 86_400, secure: useRuntimeConfig(event).session.cookie?.secure !== false,
  })
}
export function hasAccess(event: H3Event, share: PublicShare): boolean {
  if (!share.passwordHash) return true
  const [expires = '', signature = ''] = (getCookie(event, cookieName(share)) ?? '').split('.')
  const expiresAt = Number(expires)
  if (!Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) return false
  const [given, expected] = [Buffer.from(signature), Buffer.from(accessSignature(share, expiresAt))]
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/** The share of the URL and the pages it shows. Everything that cannot be shown is the same 404. */
export async function requireShare(event: H3Event): Promise<{ share: PublicShare, branch: PageSummary[] }> {
  setResponseHeaders(event, { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'strict-origin-when-cross-origin' })
  const share = await useDatabase().publicShare(getRouterParam(event, 'slug') ?? '')
  if (!share) throw notFound()
  const branch = await useDatabase().withTeam(share.teamId, ({ pages }) => pages.branch(share.pageId, share.includeChildren))
  if (!share.noindex) removeResponseHeader(event, 'X-Robots-Tag')
  return { share, branch }
}

const ref = ({ id, title, icon, color }: PageSummary): PublicPageRef => ({ id, title, icon, color })

export interface PublicDatabase { title: string, type: 'table' | 'list', fields: Field[], rows: { id: string, values: RowValues }[], pages: PublicPageRef[], files: { id: string, filename: string, mime: string }[] }

/** What the first view shows, and nothing else: hidden fields, filtered rows and unused options stay inside. */
async function publicDatabase(scope: TeamScope, id: string, visible: Map<string, PageSummary>): Promise<PublicDatabase | null> {
  const database = await scope.databases.get(id, false).catch(() => null)
  const view = database?.views[0]
  if (!database || !view || database.readOnly || !visible.has(database.pageId)) return null
  const fields = database.fields.filter(field => field.type !== 'lookup')
  const shown = fields.filter(field => field.type !== 'rowRelation' && !view.hidden.includes(field.id))
  const rows = queryRows(fields, database.rows, { filter: view.filter, sorts: view.sorts }, { pageTitle: pageId => visible.get(pageId)?.title })
    .map(row => ({
      id: row.id,
      values: Object.fromEntries(shown.flatMap((field) => {
        const value = row.values[field.id]
        if (value === undefined) return []
        if (isFileField(field)) {
          const known = (value as string[]).filter(fileId => database.files.some(file => file.id === fileId))
          return known.length ? [[field.id, known]] : []
        }
        if (field.type !== 'relation') return [[field.id, value]]
        const linked = (value as string[]).filter(pageId => visible.has(pageId))
        return linked.length ? [[field.id, linked]] : []
      })) as RowValues,
    }))
  const used = (field: Field, option: FieldOption) => rows.some((row) => {
    const value = row.values[field.id]
    return Array.isArray(value) ? value.includes(option.id) : value === option.id
  })
  const listed = (keep: (field: Field) => boolean) => new Set(rows.flatMap(row => shown.filter(keep).flatMap(field => (row.values[field.id] as string[] | undefined) ?? [])))
  const linked = listed(field => field.type === 'relation')
  const attached = listed(isFileField)
  return {
    title: database.title,
    type: view.type,
    fields: shown.map(({ id: fieldId, name, type, currency, options, multiline }) => ({ id: fieldId, name, type, ...(currency ? { currency } : {}), ...(multiline ? { multiline } : {}), ...(options ? { options: options.filter(option => used({ id: fieldId, name, type }, option)) } : {}) })),
    rows,
    pages: [...linked].map(pageId => ref(visible.get(pageId)!)),
    files: database.files.filter(file => attached.has(file.id)).map(({ id: fileId, filename, mime }) => ({ id: fileId, filename, mime })),
  }
}

export async function publicPage(share: PublicShare, branch: PageSummary[], pageId: string) {
  const visible = new Map(branch.map(page => [page.id, page]))
  const page = visible.get(pageId)
  if (!page) throw notFound()
  return useDatabase().withTeam(share.teamId, async (scope) => {
    const json = await scope.pages.contentJson(pageId) as JSONContent
    const databases = new Map<string, PublicDatabase | null>()
    for (const id of referencedDatabases(json)) databases.set(id, await publicDatabase(scope, id, visible))
    const content = publicDocument(json, { page: id => (visible.has(id) ? ref(visible.get(id)!) : null), database: id => databases.get(id) ?? null })
    const ancestors: PublicPageRef[] = []
    for (let parent = page.id === share.pageId ? undefined : visible.get(page.parentId ?? ''); parent; parent = parent.id === share.pageId ? undefined : visible.get(parent.parentId ?? '')) ancestors.unshift(ref(parent))
    return {
      ...ref(page),
      fullWidth: page.fullWidth,
      cover: page.coverFileId ? { fileId: page.coverFileId, position: page.coverPosition } : null,
      ancestors,
      children: branch.filter(child => child.parentId === page.id && child.id !== share.pageId).map(ref),
      content,
    }
  })
}
export type PublicPage = Awaited<ReturnType<typeof publicPage>>

/** A file is public only while a public page shows it: in the page, or in what a database of the page shows. */
export async function publicFile(share: PublicShare, branch: PageSummary[], pageId: string, fileId: string) {
  const page = branch.find(item => item.id === pageId)
  if (!page) throw notFound()
  const visible = new Map(branch.map(item => [item.id, item]))
  return useDatabase().withTeam(share.teamId, async (scope) => {
    const json = await scope.pages.contentJson(pageId) as JSONContent
    let shown = page.coverFileId === fileId || referencedFiles(publicDocument(json, { page: () => null, database: () => null })).includes(fileId)
    for (const id of shown ? [] : referencedDatabases(json)) {
      if ((await publicDatabase(scope, id, visible))?.files.some(file => file.id === fileId)) { shown = true; break }
    }
    if (!shown) throw notFound()
    return scope.files.getUploaded(fileId)
  })
}

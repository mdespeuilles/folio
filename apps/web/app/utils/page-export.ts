import { DATABASE_SCHEME, FILE_SCHEME, jsonToMarkdown, PAGE_SCHEME, referencedDatabases, referencedFiles } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'

export type ExportFormat = 'markdown' | 'json'

export const safeName = (name: string, fallback: string) =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 100) || fallback

/** Labels of links to pages follow the current titles. */
function withCurrentTitles(node: JSONContent, title: (id: string) => string | undefined): JSONContent {
  const id = node.type === 'pageLink' ? node.attrs?.pageId : node.type === 'mention' && node.attrs?.kind === 'page' ? node.attrs.target : undefined
  const label = id && title(id)
  return {
    ...node,
    ...(label ? { attrs: { ...node.attrs, label } } : {}),
    ...(node.content ? { content: node.content.map(child => withCurrentTitles(child, title)) } : {}),
  }
}

/** Names kept by attachments and videos; images have none. */
function fileNames(node: JSONContent, names = new Map<string, string>()): Map<string, string> {
  if (node.attrs?.fileId && node.attrs.name) names.set(node.attrs.fileId, node.attrs.name)
  node.content?.forEach(child => fileNames(child, names))
  return names
}

async function fetchFile(url: string): Promise<{ type: string, data: Uint8Array<ArrayBuffer> } | null> {
  const response = await fetch(url)
  if (response.status === 404) return null // deleted file: the export goes on without it
  if (!response.ok) throw new Error(`file ${response.status}`)
  return { type: response.headers.get('content-type') ?? '', data: new Uint8Array(await response.arrayBuffer()) }
}

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif' }

/** A single file, or a ZIP with the files of the page when it has some. */
export async function exportPage(options: {
  format: ExportFormat, page: PageItem, content: JSONContent, team: string, untitled: string, titleOf: (id: string) => string | undefined
}): Promise<{ filename: string, blob: Blob }> {
  const { format, page, team } = options
  const base = safeName(page.title, options.untitled)
  const content = withCurrentTitles(options.content, options.titleOf)
  // The rows are not in the document: they are added to what leaves the app, with their files.
  const databases = new Map<string, DatabaseItem>()
  for (const id of referencedDatabases(content)) {
    const database = await $fetch<DatabaseItem>(`/api/t/${team}/databases/${id}`).catch((e) => { if (e?.statusCode === 404) return null; throw e })
    if (database) databases.set(id, database)
  }
  const shownFiles = [...databases.values()].flatMap(database => database.files)
  const ids = [...new Set([...referencedFiles(content), ...(page.coverFileId ? [page.coverFileId] : []), ...shownFiles.map(file => file.id)])]
  const names = fileNames(content)
  for (const file of shownFiles) if (!names.has(file.id)) names.set(file.id, file.filename)
  const files: { id: string, name: string, data: Uint8Array<ArrayBuffer> }[] = []
  for (const id of ids) {
    const file = await fetchFile(`/api/t/${team}/files/${id}`)
    if (!file) continue
    const name = names.get(id)
    files.push({ id, name: `files/${id.slice(0, 8)}${name ? `-${safeName(name, 'file')}` : `.${EXTENSIONS[file.type] ?? 'bin'}`}`, data: file.data })
  }
  const pathOf = new Map(files.map(file => [file.id, file.name]))

  let text: string
  if (format === 'json') {
    const { title, icon, color, fullWidth, coverFileId, coverPosition, updatedAt } = page
    text = JSON.stringify({ format: 'folio-page', version: 1, title, icon, color, fullWidth, coverFileId, coverPosition, updatedAt, files: Object.fromEntries(pathOf), databases: [...databases.values()].map(({ readOnly: _readOnly, ...database }) => database), content }, null, 2)
  }
  else {
    const cover = page.coverFileId && pathOf.get(page.coverFileId)
    const body = jsonToMarkdown(content)
      .replace(new RegExp(`^\\[[^\\n]*\\]\\(${DATABASE_SCHEME}([0-9a-f-]{36}) "folio:database"\\)$`, 'gm'), (all, id: string) => {
        const database = databases.get(id)
        return database ? `**${database.title.replace(/[*\\]/g, '\\\\$&') || options.untitled}**\n\n${toMarkdownTable(database.fields, database.rows, { pageTitle: options.titleOf, fileName: id => pathOf.get(id) ?? names.get(id) })}` : all
      })
      .replace(new RegExp(`\\(${FILE_SCHEME}([0-9a-f-]{36})`, 'g'), (all, id: string) => (pathOf.has(id) ? `(${encodeURI(pathOf.get(id)!).replace(/[()]/g, char => (char === '(' ? '%28' : '%29'))}` : all))
      .replace(new RegExp(`\\(${PAGE_SCHEME}([0-9a-f-]{36})`, 'g'), (_all, id: string) => `(${location.origin}/t/${team}/p/${id}`)
    text = `# ${page.title || options.untitled}\n\n${cover ? `![](${encodeURI(cover)})\n\n` : ''}${body}`
  }
  const extension = format === 'json' ? 'json' : 'md'
  if (!files.length) return { filename: `${base}.${extension}`, blob: new Blob([text], { type: format === 'json' ? 'application/json' : 'text/markdown' }) }
  return { filename: `${base}.zip`, blob: createZip([{ name: `${base}.${extension}`, data: new TextEncoder().encode(text) }, ...files]) }
}

export function downloadBlob(filename: string, blob: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

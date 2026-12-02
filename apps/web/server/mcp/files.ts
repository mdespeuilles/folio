import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { FileRow } from '@folio/db'
import { deriveContent, insertNodes, parseHttpUrl, type Place, referencedFiles, writeDocument } from '@folio/editor'
import { fileKey } from '@folio/storage'
import type { JSONContent } from '@tiptap/core'
import { z } from 'zod'
import { type McpContext, pageUrl, readDocument, ToolError } from './context.ts'
import { Answer, answer } from './tools.ts'

const id = z.uuid().describe('Id given by another tool')
const mimeType = z.string().max(100).regex(/^[a-z]+\/[\w.+-]+$/)
/** Below the size of a request, once in base64. */
const MAX_INLINE = 2.5 * 1024 * 1024
/** What a program can look at. */
const MAX_SHOWN_IMAGE = 3 * 1024 * 1024
const MAX_SHOWN_TEXT = 100 * 1024
const SHOWN_IMAGES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const isText = (mime: string) => /^text\/|^application\/(?:json|xml|yaml|x-yaml|javascript|sql)$|\+(?:json|xml)$/.test(mime)
const MINUTE_MS = 60_000

// eslint-disable-next-line no-control-regex
const cleanName = (name: string) => name.toWellFormed().replace(/[\u0000-\u001F\u007F/\\]+/g, ' ').trim().slice(-255) || 'file'
const kindOf = (mime: string) => (isImageType(mime) ? 'image' : isVideoType(mime) ? 'video' : 'file')
const describe = (file: FileRow) => ({ file_id: file.id, name: file.filename, mime: file.mime, size: file.size })

function checkSize(mime: string, size: number) {
  const max = isImageType(mime) ? MAX_FILE_SIZE : MAX_ATTACHMENT_SIZE
  if (!size) throw new ToolError('The file is empty.')
  if (size > max) throw new ToolError(`The file is too large: ${max / 1024 / 1024} MB at most.`)
}

/** The block people get when they drop the same file in a page. */
function blockFor(file: Pick<FileRow, 'id' | 'filename' | 'mime' | 'size'>, caption: string | undefined): JSONContent {
  const kind = kindOf(file.mime)
  if (caption && kind !== 'image') throw new ToolError('Only an image has a caption.')
  if (kind === 'image') return { type: 'image', attrs: { fileId: file.id }, ...(caption ? { content: [{ type: 'text', text: caption }] } : {}) }
  if (kind === 'video') return { type: 'embed', attrs: { fileId: file.id, name: file.filename } }
  return { type: 'file', attrs: { fileId: file.id, name: file.filename, size: file.size, mime: file.mime } }
}

function decodeBase64(data: string): Buffer {
  const text = data.replace(/^data:[^,]{0,200};base64,/, '').replace(/\s/g, '')
  if (!/^[\w+/-]+={0,2}$/.test(text)) throw new ToolError('data is not valid base64.')
  const bytes = Buffer.from(text, 'base64')
  if (bytes.length > MAX_INLINE) throw new ToolError('Too large for data (2.5 MB at most): use create_upload, or url.')
  return bytes
}

/** A file of the team, its upload confirmed against S3 when it was sent with create_upload. */
export async function uploadedFile(ctx: McpContext, fileId: string): Promise<FileRow> {
  const file = await ctx.withTeam(({ files }) => files.getVisible(fileId))
  if (file.uploadedAt) return file
  const stat = await useObjectStorage().stat(ctx.team.id, file.s3Key)
  if (stat?.size !== file.size) throw new ToolError('The upload is not complete: send the bytes to upload_url first.')
  await ctx.withTeam(({ files }) => files.confirm(fileId))
  return file
}

export function registerFileTools(server: McpServer, ctx: McpContext) {
  const teamId = ctx.team.id

  server.registerTool('list_files', {
    title: 'List the files of a page',
    description: 'Images, videos and attachments a page shows, in reading order, with the id of their block. Read one with get_file.',
    inputSchema: { page_id: id },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, answer(async ({ page_id: pageId }) => {
    const doc = await readDocument(ctx, pageId)
    return ctx.withTeam(async ({ pages, files }) => {
      const page = await pages.getLive(pageId)
      // Only what belongs to the team: an id written in a page proves nothing.
      const known = new Map((await files.listUploaded([...referencedFiles(doc).filter(isFileId), ...(page.coverFileId ? [page.coverFileId] : [])])).map(file => [file.id, file]))
      const blocks: object[] = []
      const walk = (node: JSONContent) => {
        const file = known.get(String(node.attrs?.fileId))
        if (file) blocks.push({ block_id: node.attrs?.id, kind: kindOf(file.mime), ...describe(file), ...(node.type === 'image' && node.content?.length ? { caption: node.content.map(child => child.text ?? '').join('') } : {}) })
        node.content?.forEach(walk)
      }
      walk(doc)
      const cover = known.get(page.coverFileId ?? '')
      return { page_id: pageId, url: pageUrl(ctx, pageId), files: blocks, cover: cover ? describe(cover) : null }
    })
  }))

  server.registerTool('get_file', {
    title: 'Read a file',
    description: 'A file of the team: its name, type and size, and an address to download it, valid for 5 minutes. An image (up to 3 MB) is shown; a text (up to 100 KB) is given. File ids come from list_files, or from folio-file:<id> in the Markdown of a page.',
    inputSchema: { file_id: id },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, answer(async ({ file_id: fileId }) => {
    const file = await ctx.withTeam(({ files }) => files.getVisible(fileId))
    if (!file.uploadedAt) throw new ToolError('This file has not been uploaded yet.')
    const storage = useObjectStorage()
    const data = { ...describe(file), page_id: file.pageId, page_url: pageUrl(ctx, file.pageId), download_url: await storage.signDownload(teamId, file.s3Key, { mime: file.mime, filename: file.filename, inline: false }) }
    if (isImageType(file.mime) && file.size <= MAX_SHOWN_IMAGE) {
      const bytes = await storage.read(teamId, file.s3Key)
      // A wrong type would make the whole answer unreadable.
      const mime = sniffImage(bytes)
      if (mime && SHOWN_IMAGES.includes(mime)) return new Answer(data, [{ type: 'image', data: bytes.toString('base64'), mimeType: mime }])
    }
    if (isText(file.mime) && file.size <= MAX_SHOWN_TEXT) return new Answer(data, [{ type: 'text', text: (await storage.read(teamId, file.s3Key)).toString('utf8') }])
    return data
  }))

  if (!ctx.canWrite) return

  server.registerTool('create_upload', {
    title: 'Prepare an upload',
    description: 'For a file on your computer, up to 200 MB (25 MB for an image). Returns an address valid for 5 minutes: send the bytes there with PUT and the given headers (curl -T <file> -H "Content-Type: …" "<upload_url>"), then call add_file with the file_id to show it in the page, or give it to a file or image field of a database of this page with upsert_rows.',
    inputSchema: { page_id: id, filename: z.string().min(1).max(255), mime: mimeType, size: z.int().min(1).max(MAX_ATTACHMENT_SIZE).describe('Exact size in bytes') },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, answer(async ({ page_id: pageId, filename, mime, size }) => {
    checkSize(mime, size)
    const fileId = crypto.randomUUID()
    const s3Key = fileKey(teamId, fileId)
    await ctx.withTeam(async ({ pages, files }) => {
      await pages.getLive(pageId)
      await files.create({ id: fileId, pageId, s3Key, filename: cleanName(filename), mime, size })
    })
    return { file_id: fileId, upload_url: await useObjectStorage().signUpload(teamId, s3Key, { mime, size }), method: 'PUT', headers: { 'Content-Type': mime }, expires_in_seconds: 300 }
  }))

  server.registerTool('add_file', {
    title: 'Add an image or a file',
    description: 'Shows an image, a video or an attachment in a page: after or before a block, or at the start or the end (default: the end). Give one source: url (a public web address, copied into Folio, 25 MB at most), data (base64, 2.5 MB at most, with a filename), or file_id (after create_upload, or a file of the team already there). To change the caption of an image afterwards use update_block; to take it out of the page, delete_block. With in_page false the file is only stored, for a file or image field of a database of this page (upsert_rows).',
    inputSchema: {
      page_id: id,
      url: z.string().max(2000).optional(),
      data: z.string().max(Math.ceil(MAX_INLINE * 1.4)).optional(),
      file_id: id.optional(),
      filename: z.string().min(1).max(255).optional(),
      mime: mimeType.optional().describe('Type of data, when it is not an image'),
      caption: z.string().max(1000).optional().describe('Images only'),
      in_page: z.boolean().default(true).describe('False: store the file without showing it in the page'),
      after_block_id: id.optional(), before_block_id: id.optional(), position: z.enum(['start', 'end']).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, answer(async ({ page_id: pageId, url, data, file_id: fileId, filename, mime, caption: givenCaption, in_page: inPage, after_block_id: after, before_block_id: before, position }) => {
    if ([url, data, fileId].filter(source => source !== undefined).length !== 1) throw new ToolError('Give exactly one of url, data and file_id.')
    if ([after, before, position].filter(Boolean).length > 1) throw new ToolError('Give only one of after_block_id, before_block_id and position.')
    if (fileId && (filename || mime)) throw new ToolError('The name and the type of this file are already known.')
    if (data !== undefined && !filename) throw new ToolError('Give a filename with data.')
    const place: Place = after ? { after } : before ? { before } : position ?? 'end'
    const caption = givenCaption?.toWellFormed().replace(/[\0\r\n]+/g, ' ').trim() || undefined

    if (!inPage) {
      if (after || before || position || givenCaption) throw new ToolError('A file that is not shown in the page has no place and no caption.')
      if (fileId) throw new ToolError('This file is already stored: give its file_id to upsert_rows.')
      const file = await store(pageId, url === undefined ? { body: decodeBase64(data!), mime: '', filename: '' } : await download(url), { filename, mime })
      return { page_id: pageId, kind: kindOf(file.mime), ...describe(file) }
    }
    // Refused before anything is copied, when the block has no place here.
    await ctx.withTeam(({ pages }) => pages.getLive(pageId))
    await withLiveDocument(ctx, pageId, ({ doc }) => { insertNodes(deriveContent(doc).contentJson as JSONContent, place, [{ type: 'image', attrs: { fileId: crypto.randomUUID() } }]) })

    const file = fileId ? await uploaded(fileId) : await store(pageId, url === undefined ? { body: decodeBase64(data!), mime: '', filename: '' } : await download(url), { filename, mime, caption })
    const block = blockFor(file, caption)
    try {
      return await withLiveDocument(ctx, pageId, ({ doc }) => {
        const { doc: next, ids } = insertNodes(deriveContent(doc).contentJson as JSONContent, place, [block])
        writeDocument(doc, next)
        return { page_id: pageId, block_id: ids.at(-1), kind: kindOf(file.mime), ...describe(file) }
      }, 'mcp')
    }
    catch (error) {
      if (fileId) throw error
      console.error('[mcp] file stored without its block', file.id, error)
      throw new ToolError(`The file is stored (file_id ${file.id}) but could not be placed. Read the page again: if it is not there, call add_file with this file_id.`)
    }
  }))

  const uploaded = (fileId: string) => uploadedFile(ctx, fileId)

  async function download(address: string) {
    rateLimitAll(`mcp-download:${teamId}`, 60, MINUTE_MS)
    const parsed = parseHttpUrl(address)
    const found = parsed && await downloadPublic(parsed, MAX_FILE_SIZE)
    if (found === 'too_large') throw new ToolError('The file is too large: 25 MB at most from an address. Use create_upload.')
    if (!found) throw new ToolError('This address cannot be read. It must be public, and give the file itself.')
    if (/^(?:text\/html|application\/xhtml\+xml)$/.test(found.mime)) throw new ToolError('This address gives a web page, not a file.')
    return found
  }

  async function store(pageId: string, source: { body: Buffer, mime: string, filename: string }, given: { filename?: string, mime?: string, caption?: string }): Promise<FileRow> {
    const { body } = source
    const sniffed = sniffImage(body)
    const declared = given.mime ?? source.mime
    const mime = sniffed ?? (mimeType.safeParse(declared).success ? declared : 'application/octet-stream')
    if (isImageType(mime) && !sniffed) throw new ToolError('These bytes are not a valid image.')
    checkSize(mime, body.length)
    const fileId = crypto.randomUUID()
    const row = { id: fileId, pageId, s3Key: fileKey(teamId, fileId), filename: cleanName(given.filename ?? source.filename), mime, size: body.length }
    blockFor(row, given.caption)
    const file = await ctx.withTeam(async ({ pages, files }) => {
      await pages.getLive(pageId)
      return files.create(row)
    })
    try { await useObjectStorage().put(teamId, row.s3Key, body, mime) }
    catch (error) {
      await ctx.withTeam(({ files }) => files.remove(fileId)).catch(() => {})
      throw error
    }
    await ctx.withTeam(({ files }) => files.confirm(fileId))
    return file
  }
}

const isFileId = (value: string) => id.safeParse(value).success

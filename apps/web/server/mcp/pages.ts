import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { annotatedMarkdown, blockOutline, contentFromJson, deleteBlock, deriveContent, insertBlocks, jsonToMarkdown, readMarkdownFile, replaceBlock, replaceDocument, writeDocument } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'
import { z } from 'zod'
import { databaseUrl, type McpContext, pageUrl, readDocument, ToolError, withTitles } from './context.ts'
import { answer, MAX_MARKDOWN } from './tools.ts'

const id = z.uuid().describe('Id given by another tool')
const markdown = z.string().max(MAX_MARKDOWN).describe('Markdown. Besides the usual syntax: GitHub alerts (> [!NOTE]) are callouts, $$…$$ is an equation, <details> is a toggle, [TOC] a table of contents, columns are <!-- columns -->, <!-- column --> before the content of each one (2 to 5; <!-- column 2 --> is twice as wide), then <!-- /columns -->, each comment alone on its line; [Title](folio-page:<id>) mentions a page, [12 Dec](folio-date:2026-12-12) a date. ![caption](folio-file:<id>) shows an image of the team; an image from the web is not copied: use add_file.')
const plain = (snippet: string) => snippet.replace(/[\u0001\u0002]/g, '') // eslint-disable-line no-control-regex

export function registerPageTools(server: McpServer, ctx: McpContext) {
  async function editDocument<T>(pageId: string, change: (doc: JSONContent) => { doc: JSONContent, result: T }, title?: string): Promise<T> {
    await ctx.withTeam(({ pages }) => pages.getLive(pageId))
    return withLiveDocument(ctx, pageId, async ({ doc, notify }) => {
      const { doc: next, result } = change(deriveContent(doc).contentJson as JSONContent)
      writeDocument(doc, next)
      if (title !== undefined) {
        await ctx.withTeam(({ pages }) => pages.update(pageId, { title }))
        notify('meta-changed')
      }
      return result
    }, 'mcp')
  }

  server.registerTool('search_pages', {
    title: 'Search pages',
    description: 'Finds pages of the team by words of their title or content (prefixes, accents ignored), and also by meaning: `similar` lists pages whose content is close to the query without using its words, closest first, with the passage that matched (score from 0 to 1, 0.8 and above is related). Also returns matching database rows. Without a query: the most recently edited pages.',
    inputSchema: { query: z.string().max(200).default(''), limit: z.int().min(1).max(50).default(20) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, answer(async ({ query, limit }) => {
    const embedder = useEmbedder()
    // Computed before the transaction: the model can take a moment, a connection must not wait for it.
    const embedding = embedder && query.trim().length >= 3 ? await embedder.query(query).catch(() => null) : null
    return ctx.withTeam(async (scope) => {
      const { pages, databases } = scope
      const all = await pages.list()
      const byId = new Map(all.map(page => [page.id, page]))
      const path = (pageId: string | null): string[] => {
        const out: string[] = []
        for (let page = byId.get(pageId ?? ''); page && out.length < 50; page = byId.get(page.parentId ?? '')) out.unshift(page.title)
        return out
      }
      const describe = (page: typeof all[number]) => ({ id: page.id, title: page.title, path: path(page.parentId), url: pageUrl(ctx, page.id), updated_at: page.updatedAt })
      if (!query.trim()) return { pages: [...all].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, limit).map(describe), rows: [], similar: [] }
      const found = await pages.search(query)
      const rows = await databases.search(query)
      const words = new Set(found.slice(0, limit).map(hit => hit.id))
      const similar = embedding ? await similarPages(scope, embedding, embedder!.model, { limit, nearBest: false }) : []
      return {
        pages: found.slice(0, limit).flatMap(hit => (byId.has(hit.id) ? [{ ...describe(byId.get(hit.id)!), excerpt: plain(hit.snippet) }] : [])),
        rows: rows.slice(0, limit).map(row => ({ id: row.id, title: row.title, database_id: row.databaseId, database: row.databaseTitle, excerpt: plain(row.snippet), url: databaseUrl(ctx, row.databaseId) })),
        similar: similar.filter(hit => !words.has(hit.pageId) && byId.has(hit.pageId)).map(hit => ({ ...describe(byId.get(hit.pageId)!), passage: hit.content, score: Math.round(hit.score * 1000) / 1000 })),
      }
    })
  }))

  server.registerTool('get_page', {
    title: 'Read a page',
    description: 'A page in Markdown. Each top-level block is preceded by its id in a comment (<!-- id: … -->): use these ids with update_block, insert_blocks and delete_block. Set nested_ids to also list the blocks inside lists, columns, callouts… with their ids.',
    inputSchema: { page_id: id, nested_ids: z.boolean().default(false) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, answer(async ({ page_id: pageId, nested_ids: nested }) => {
    const doc = await readDocument(ctx, pageId)
    return ctx.withTeam(async ({ pages, databases }) => {
      const all = await pages.list()
      const page = await pages.getLive(pageId)
      const titles = new Map(all.map(item => [item.id, item.title]))
      const databaseTitles = new Map((await databases.list()).map(item => [item.id, item.title]))
      const current = withTitles(doc, pid => titles.get(pid), did => databaseTitles.get(did))
      return {
        id: page.id, title: page.title, icon: page.icon, color: page.color, url: pageUrl(ctx, page.id), parent: page.parentId ? { id: page.parentId, title: titles.get(page.parentId) ?? '' } : null,
        children: all.filter(item => item.parentId === page.id).map(item => ({ id: item.id, title: item.title })), updated_at: page.updatedAt,
        markdown: annotatedMarkdown(current),
        ...(nested ? { blocks: blockOutline(current) } : {}),
      }
    })
  }))

  if (!ctx.canWrite) return

  server.registerTool('create_page', {
    title: 'Create a page',
    description: 'Creates a page, at the root of the team or under another page.',
    inputSchema: { title: z.string().max(300), markdown: markdown.optional(), parent_id: id.optional(), icon: z.enum(PAGE_ICON_NAMES).optional(), color: z.enum(PAGE_COLOR_NAMES).optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, answer(async ({ title, markdown: source, parent_id: parentId, icon, color }) => {
    // The title is not written twice.
    const content = source?.trim() ? readMarkdownFile(title, source) : null
    // Read as an edit in every case: it says what is wrong with the Markdown.
    const read = source?.trim() ? replaceDocument({ type: 'doc', content: [] }, source) : undefined
    const body = content && content.title.trim() === title.trim() ? content.content : read
    const page = await ctx.withTeam(({ pages }) => pages.create({
      title: title.replaceAll('\u0000', ''), parentId: parentId ?? null, icon, color, createdBy: ctx.userId,
      ...contentFromJson(body ? replaceDocument({ type: 'doc', content: [] }, jsonToMarkdown(body)) : undefined),
    }))
    return { id: page.id, title: page.title, url: pageUrl(ctx, page.id) }
  }))

  server.registerTool('update_page', {
    title: 'Rewrite a page',
    description: 'Replaces the whole content of a page. Keep the id comments of get_page in front of the blocks you keep or change, so that links and comments to them stay valid. To change a few blocks, prefer update_block, insert_blocks and delete_block. Give only a title to rename the page.',
    inputSchema: { page_id: id, markdown: markdown.optional(), title: z.string().max(300).optional() },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, answer(async ({ page_id: pageId, markdown: source, title }) => {
    if (source === undefined && title === undefined) throw new ToolError('Give a title, some Markdown, or both.')
    await editDocument(pageId, doc => ({ doc: source === undefined ? doc : replaceDocument(doc, source), result: null }), title?.replaceAll('\u0000', ''))
    return { id: pageId, url: pageUrl(ctx, pageId) }
  }))

  server.registerTool('update_block', {
    title: 'Replace a block',
    description: 'Replaces one block by Markdown (one or several blocks). The first one keeps the id and the colors.',
    inputSchema: { page_id: id, block_id: id, markdown },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, answer(async ({ page_id: pageId, block_id: blockId, markdown: source }) => {
    await editDocument(pageId, doc => ({ doc: replaceBlock(doc, blockId, source), result: null }))
    return { page_id: pageId, block_id: blockId }
  }))

  server.registerTool('insert_blocks', {
    title: 'Insert blocks',
    description: 'Inserts Markdown after or before a block, or at the start or the end of the page (default: the end). Returns the ids of the new blocks.',
    inputSchema: { page_id: id, markdown, after_block_id: id.optional(), before_block_id: id.optional(), position: z.enum(['start', 'end']).optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, answer(async ({ page_id: pageId, markdown: source, after_block_id: after, before_block_id: before, position }) => {
    if ([after, before, position].filter(Boolean).length > 1) throw new ToolError('Give only one of after_block_id, before_block_id and position.')
    const ids = await editDocument(pageId, (doc) => {
      const { doc: next, ids: added } = insertBlocks(doc, after ? { after } : before ? { before } : position ?? 'end', source)
      return { doc: next, result: added }
    })
    return { page_id: pageId, block_ids: ids }
  }))

  server.registerTool('delete_block', {
    title: 'Delete a block',
    description: 'Deletes one block, with everything it contains.',
    inputSchema: { page_id: id, block_id: id },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  }, answer(async ({ page_id: pageId, block_id: blockId }) => {
    await editDocument(pageId, doc => ({ doc: deleteBlock(doc, blockId), result: null }))
    return { page_id: pageId, deleted: blockId }
  }))
}

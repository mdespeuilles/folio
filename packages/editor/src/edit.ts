import type { JSONContent } from '@tiptap/core'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { Transform } from '@tiptap/pm/transform'
import { initProseMirrorDoc, updateYFragment } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { MAX_COLUMNS } from './extensions/columns.ts'
import { importedContent } from './import.ts'
import { jsonToMarkdown, markdownToJson } from './markdown.ts'
import { BLOCK_TYPES, folioSchema } from './schema.ts'
import { jsonToText } from './text.ts'
import { YDOC_FIELD } from './ydoc.ts'

/** Edits made outside of the editor (MCP): everything is addressed by block id. */

/** The message says what to do instead: it is read by the program that made the edit. */
export class EditError extends Error {}

const BLOCKS = new Set(BLOCK_TYPES)
const ID_COMMENT = /^<!-- id: ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}) -->[^\S\n]*$/
/** What Markdown cannot say, and an edit keeps. */
const KEPT = ['blockColor', 'blockBackground', 'icon']
/** Parts of a block that make no sense on their own. */
const PARTS = new Set(['detailsSummary', 'detailsContent', 'column', 'tableRow', 'tableHeader', 'tableCell'])
const ITEMS: Record<string, string[]> = { listItem: ['bulletList', 'orderedList'], taskItem: ['taskList'] }

const blockMarkdown = (node: JSONContent) => jsonToMarkdown({ type: 'doc', content: [node] }).trim()

/** Markdown of a page, each top-level block preceded by its id. */
export const annotatedMarkdown = (doc: JSONContent): string =>
  (doc.content ?? []).map(node => `<!-- id: ${node.attrs?.id} -->\n${blockMarkdown(node)}`).join('\n\n') + '\n'

export interface BlockOutline { id: string, type: string, parent: string | null, text: string }
/** Every block that has an id, nested ones included. */
export function blockOutline(doc: JSONContent): BlockOutline[] {
  const out: BlockOutline[] = []
  const walk = (node: JSONContent, parent: string | null) => {
    const id = node.attrs?.id as string | undefined
    if (id && node.type) out.push({ id, type: node.type, parent, text: jsonToText({ type: 'doc', content: [node] }).replace(/\s+/g, ' ').slice(0, 80) })
    node.content?.forEach(child => walk(child, id ?? parent))
  }
  walk(doc, null)
  return out
}

const COLUMN_MARK = /<!--\s*\/?columns?\b[^>]*-->/i
const COLUMNS_HELP = 'Columns are written: <!-- columns -->, then <!-- column --> before the content of each one, then <!-- /columns -->; each comment alone on its line, without id comments inside.'

/** Lines of Markdown, and whether each one is code. */
function* lines(markdown: string): Generator<{ line: string, code: boolean }> {
  let fence = ''
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    const code = !!fence
    if (mark && !fence) fence = mark
    else if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = ''
    yield { line, code }
  }
}

/** Columns that were not understood stay as text: refused rather than shown as comments. */
function parse(markdown: string): JSONContent[] {
  const content = importedContent(markdownToJson(markdown)).content ?? []
  // Alone on its line and not escaped: a text about columns is not one.
  if ([...lines(markdown)].some(({ line, code }) => !code && COLUMN_MARK.exec(line)?.[0] === line.trim())) {
    const left = (node: JSONContent): boolean => node.type === 'paragraph' ? COLUMN_MARK.test(jsonToText({ type: 'doc', content: [node] })) : !!node.content?.some(left)
    if (content.some(left)) throw new EditError(COLUMNS_HELP)
  }
  return content
}

/** The same limits as the interface, for new rows only: an imported page may already have others. */
function limitColumns(nodes: JSONContent[]): JSONContent[] {
  for (const node of nodes) {
    const count = node.content?.length ?? 0
    if (node.type === 'columns' && (count < 2 || count > MAX_COLUMNS)) throw new EditError(`A row has 2 to ${MAX_COLUMNS} columns, this one has ${count}.`)
    limitColumns(node.content ?? [])
  }
  return nodes
}

/** Splits on id comments, outside of code blocks. */
function segments(markdown: string): { id: string | null, text: string }[] {
  const out: { id: string | null, lines: string[] }[] = [{ id: null, lines: [] }]
  for (const { line, code } of lines(markdown)) {
    const id = code ? undefined : ID_COMMENT.exec(line)?.[1]
    if (id) out.push({ id, lines: [] })
    else out.at(-1)!.lines.push(line)
  }
  return out.map(({ id, lines }) => ({ id, text: lines.join('\n').trim() })).filter(segment => segment.text)
}

const keepAttributes = (node: JSONContent, previous: JSONContent): JSONContent => {
  const kept = node.type === previous.type ? Object.fromEntries(KEPT.filter(key => previous.attrs?.[key]).map(key => [key, previous.attrs![key]])) : {}
  return { ...node, attrs: { ...node.attrs, ...kept, id: previous.attrs?.id } }
}

/** Whole document from Markdown. A block that did not change keeps its id and everything Markdown cannot say; so does one preceded by its id. */
export function replaceDocument(doc: JSONContent, markdown: string): JSONContent {
  const old = doc.content ?? []
  const byId = new Map(old.map(node => [node.attrs?.id as string, node]))
  const used = new Set<string>()
  const named = segments(markdown).map(({ id, text }) => {
    const previous = id && !used.has(id) ? byId.get(id) : undefined
    if (previous) used.add(id!)
    return { previous, nodes: parse(text) }
  })
  // Unnamed blocks: matched to the old ones that say exactly the same.
  const same = new Map<string, JSONContent[]>()
  for (const node of old) {
    if (used.has(node.attrs?.id)) continue
    const key = blockMarkdown(node)
    same.set(key, [...same.get(key) ?? [], node])
  }
  const content = named.flatMap(({ previous, nodes }) => nodes.map((node, index) => {
    const text = blockMarkdown(node)
    if (previous && index === 0) return blockMarkdown(previous) === text ? previous : keepAttributes(limitColumns([node])[0]!, previous)
    return same.get(text)?.shift() ?? limitColumns([node])[0]!
  }))
  const next = { type: 'doc', content: content.length ? content : [{ type: 'paragraph', attrs: { id: crypto.randomUUID() } }] }
  return checked(next)
}

function checked(doc: JSONContent): JSONContent {
  const seen = new Set<string>()
  const ids = (node: JSONContent): JSONContent => {
    const own = node.attrs?.id as string | undefined
    const id = own && !seen.has(own) ? own : crypto.randomUUID()
    if (node.type && BLOCKS.has(node.type)) seen.add(id)
    return {
      ...node,
      ...(node.type && BLOCKS.has(node.type) ? { attrs: { ...node.attrs, id } } : {}),
      ...(node.content ? { content: node.content.map(ids) } : {}),
    }
  }
  const json = ids(doc)
  try { folioSchema().nodeFromJSON(json).check() }
  catch { throw new EditError('These blocks cannot be placed here.') }
  return json
}

function locate(doc: PMNode, id: string): { pos: number, node: PMNode, parent: PMNode } {
  let found: { pos: number, node: PMNode, parent: PMNode } | null = null
  doc.descendants((node, pos, parent) => {
    if (!found && node.isBlock && node.attrs.id === id) found = { pos, node, parent: parent! }
    return !found
  })
  if (!found) throw new EditError(`No block with id ${id} on this page. Read the page again: it may have changed.`)
  return found
}

/** New blocks in the shape their parent takes: list items inside a list, plain blocks elsewhere. */
function fit(nodes: JSONContent[], sibling: PMNode): PMNode[] {
  const schema = folioSchema()
  const item = ITEMS[sibling.type.name]
  if (!item) return nodes.map(node => schema.nodeFromJSON(node))
  return nodes.flatMap((node) => {
    if (item.includes(node.type ?? '')) return (node.content ?? []).map(child => schema.nodeFromJSON(child))
    const paragraph = node.type === 'paragraph' ? node : undefined
    const inner = schema.nodeFromJSON(paragraph ?? node)
    return [schema.nodes[sibling.type.name]!.create({ id: crypto.randomUUID() }, paragraph ? inner : [schema.nodes.paragraph!.create({ id: crypto.randomUUID() }), inner])]
  })
}

function edit(doc: JSONContent, run: (tr: Transform, root: PMNode) => void): JSONContent {
  const root = folioSchema().nodeFromJSON(doc)
  const tr = new Transform(root)
  try { run(tr, root) }
  catch (error) {
    if (error instanceof EditError) throw error
    throw new EditError('These blocks cannot be placed here.')
  }
  return checked(tr.doc.toJSON() as JSONContent)
}
const replaceExactly = (tr: Transform, from: number, to: number, nodes: PMNode[], parent: PMNode, index: number, count: number) => {
  const content = Fragment.fromArray(nodes)
  // Never let ProseMirror move things around to make them fit.
  if (!parent.canReplace(index, index + count, content)) throw new EditError(`A ${parent.type.name} cannot contain these blocks.`)
  tr.replaceWith(from, to, content)
}
const indexOf = (root: PMNode, pos: number) => root.resolve(pos).index()

export function replaceBlock(doc: JSONContent, id: string, markdown: string): JSONContent {
  return edit(doc, (tr, root) => {
    const { pos, node, parent } = locate(root, id)
    if (PARTS.has(node.type.name)) throw new EditError(`A ${node.type.name} cannot be replaced on its own: update the block that contains it.`)
    if (!markdown.trim()) throw new EditError('The Markdown is empty: use delete_block to remove a block.')
    const nodes = fit(limitColumns(parse(markdown)), node)
    const first = folioSchema().nodeFromJSON(keepAttributes(nodes[0]!.toJSON() as JSONContent, node.toJSON() as JSONContent))
    replaceExactly(tr, pos, pos + node.nodeSize, [first, ...nodes.slice(1)], parent, indexOf(root, pos), 1)
  })
}

export type Place = { after: string } | { before: string } | 'start' | 'end'

export function insertBlocks(doc: JSONContent, at: Place, markdown: string): { doc: JSONContent, ids: string[] } {
  if (!markdown.trim()) throw new EditError('The Markdown is empty: nothing to insert.')
  return insertNodes(doc, at, limitColumns(parse(markdown)))
}

/** The same for blocks that were not written in Markdown. */
export function insertNodes(doc: JSONContent, at: Place, blocks: JSONContent[]): { doc: JSONContent, ids: string[] } {
  const before = new Set(blockOutline(doc).map(block => block.id))
  const next = edit(doc, (tr, root) => {
    if (at === 'start' || at === 'end') {
      const nodes = blocks.map(node => folioSchema().nodeFromJSON(node))
      const last = root.lastChild
      // Before the empty line a page may end with.
      const blank = at === 'end' && last?.type.name === 'paragraph' && last.content.size === 0
      if (blank && root.childCount === 1) { tr.replaceWith(0, root.content.size, nodes); return }
      tr.insert(at === 'start' ? 0 : root.content.size - (blank ? last.nodeSize : 0), nodes)
      return
    }
    const id = 'after' in at ? at.after : at.before
    const { pos, node, parent } = locate(root, id)
    if (PARTS.has(node.type.name)) throw new EditError(`Blocks cannot be inserted next to a ${node.type.name}: use the id of a block inside or around it.`)
    const place = 'after' in at ? pos + node.nodeSize : pos
    replaceExactly(tr, place, place, fit(blocks, node), parent, indexOf(root, pos) + ('after' in at ? 1 : 0), 0)
  })
  return { doc: next, ids: blockOutline(next).filter(block => !before.has(block.id) && (block.parent === null || before.has(block.parent))).map(block => block.id) }
}

export function deleteBlock(doc: JSONContent, id: string): JSONContent {
  return edit(doc, (tr, root) => {
    let { pos, node } = locate(root, id)
    if (PARTS.has(node.type.name) && node.type.name !== 'column' && node.type.name !== 'tableRow') throw new EditError(`A ${node.type.name} cannot be deleted on its own: delete the block that contains it.`)
    // The last block of a container takes it along: no empty list, quote or column is left behind.
    for (let $pos = root.resolve(pos); $pos.depth > 0 && $pos.parent.childCount === 1 && $pos.parent.type.name !== 'detailsContent'; $pos = root.resolve(pos)) {
      pos = $pos.before()
      node = $pos.parent
    }
    if (node.type.name === 'detailsContent' || root.resolve(pos).parent.type.name === 'detailsContent' && root.resolve(pos).parent.childCount === 1) {
      tr.replaceWith(pos, pos + node.nodeSize, folioSchema().nodes.paragraph!.create())
      return
    }
    if (root.childCount === 1 && root.resolve(pos).depth === 0) tr.replaceWith(0, root.content.size, folioSchema().nodes.paragraph!.create())
    else tr.delete(pos, pos + node.nodeSize)
  })
}

/** Brings a shared document to this content, changing only what differs. */
export function writeDocument(ydoc: Y.Doc, json: JSONContent) {
  const fragment = ydoc.getXmlFragment(YDOC_FIELD)
  const { meta } = initProseMirrorDoc(fragment, folioSchema())
  ydoc.transact(() => updateYFragment(ydoc, fragment, folioSchema().nodeFromJSON(json), meta))
}

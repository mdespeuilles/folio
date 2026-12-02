import type { Editor, JSONContent, Range } from '@tiptap/core'

export type BlockGroup = 'text' | 'lists' | 'emphasis' | 'media' | 'structure' | 'pages' | 'ai'

/**
 * Slash menu entry. Texts live in the i18n files under `editor.blocks.<id>`:
 * label, hint, shortcut (typed after "/") and keywords.
 */
export interface BlockEntry {
  id: string
  group: BlockGroup
  icon: string
  /** Color token of the icon tile. */
  color: string
  insert: (editor: Editor, range: Range, host?: BlockHost) => void
}

/** What only the app can do. */
export interface BlockHost {
  /** Creates a page under the current one, links it from the block with this id, then opens it. */
  createSubpage: (blockId: string) => void
  /** Creates a database on the current page and shows it in the block with this id. */
  createDatabase: (blockId: string) => void
  /** Opens the AI panel where the cursor is. Absent when the AI is off. */
  askAi?: () => void
}

const chain = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range)

/** Inserts a block at the cursor, replacing the line when the slash command was all it contained. */
function insertBlock(editor: Editor, range: Range, content: JSONContent) {
  editor.chain().focus().deleteRange(range).run()
  const { $from } = editor.state.selection
  const emptyLine = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
  const at = emptyLine ? { from: $from.before(), to: $from.after() } : $from.after()
  const pos = typeof at === 'number' ? at : at.from
  editor.chain().insertContentAt(at, content).setNodeSelection(pos).run()
}

const columnsOf = (count: number): JSONContent => ({ type: 'columns', content: Array.from({ length: count }, () => ({ type: 'column', content: [{ type: 'paragraph' }] })) })
const emptyTable = (rows: number, columns: number): JSONContent => ({
  type: 'table',
  content: Array.from({ length: rows }, (_, row) => ({
    type: 'tableRow',
    content: Array.from({ length: columns }, () => ({ type: row ? 'tableCell' : 'tableHeader', content: [{ type: 'paragraph' }] })),
  })),
})

/** Day in the local calendar of the reader. */
export function localIsoDate(offset = 0, from = new Date()): string {
  const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset)
  return [String(day.getFullYear()).padStart(4, '0'), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-')
}
export const dateMention = (date = localIsoDate()): JSONContent => ({ type: 'mention', attrs: { kind: 'date', target: date, label: date } })

/** Inserts a block that contains text and puts the cursor `depth` positions inside, in its first line. */
function insertContainer(editor: Editor, range: Range, content: JSONContent, depth: number) {
  editor.chain().focus().deleteRange(range).run()
  const { $from } = editor.state.selection
  const emptyLine = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
  const pos = emptyLine ? $from.before() : $from.after()
  editor.chain().insertContentAt(emptyLine ? { from: pos, to: $from.after() } : pos, content).setTextSelection(pos + depth).run()
}

export const BLOCK_ENTRIES: BlockEntry[] = [
  { id: 'paragraph', group: 'text', icon: 'type', color: 'blue', insert: (e, r) => chain(e, r).setNode('paragraph').run() },
  { id: 'heading1', group: 'text', icon: 'heading-1', color: 'purple', insert: (e, r) => chain(e, r).setNode('heading', { level: 1 }).run() },
  { id: 'heading2', group: 'text', icon: 'heading-2', color: 'purple', insert: (e, r) => chain(e, r).setNode('heading', { level: 2 }).run() },
  { id: 'heading3', group: 'text', icon: 'heading-3', color: 'purple', insert: (e, r) => chain(e, r).setNode('heading', { level: 3 }).run() },
  { id: 'blockquote', group: 'text', icon: 'text-quote', color: 'gray', insert: (e, r) => chain(e, r).toggleBlockquote().run() },
  { id: 'bulletList', group: 'lists', icon: 'list', color: 'green', insert: (e, r) => chain(e, r).toggleBulletList().run() },
  { id: 'orderedList', group: 'lists', icon: 'list-ordered', color: 'teal', insert: (e, r) => chain(e, r).toggleOrderedList().run() },
  { id: 'taskList', group: 'lists', icon: 'list-todo', color: 'green', insert: (e, r) => chain(e, r).toggleTaskList().run() },
  { id: 'details', group: 'lists', icon: 'chevron-right', color: 'orange', insert: (e, r) => chain(e, r).setDetails().updateAttributes('details', { open: true }).run() },
  { id: 'callout', group: 'emphasis', icon: 'info', color: 'yellow', insert: (e, r) => chain(e, r).setCallout('info').run() },
  { id: 'codeBlock', group: 'emphasis', icon: 'code', color: 'gray', insert: (e, r) => chain(e, r).setNode('codeBlock').run() },
  { id: 'equation', group: 'emphasis', icon: 'sigma', color: 'purple', insert: (e, r) => insertBlock(e, r, { type: 'equation', attrs: { latex: '' } }) },
  { id: 'horizontalRule', group: 'emphasis', icon: 'minus', color: 'gray', insert: (e, r) => chain(e, r).setHorizontalRule().run() },
  { id: 'image', group: 'media', icon: 'image', color: 'pink', insert: (e, r) => insertBlock(e, r, { type: 'image' }) },
  { id: 'video', group: 'media', icon: 'play', color: 'red', insert: (e, r) => insertBlock(e, r, { type: 'embed' }) },
  { id: 'embed', group: 'media', icon: 'app-window', color: 'red', insert: (e, r) => insertBlock(e, r, { type: 'embed' }) },
  { id: 'file', group: 'media', icon: 'paperclip', color: 'blue', insert: (e, r) => insertBlock(e, r, { type: 'file' }) },
  { id: 'bookmark', group: 'media', icon: 'bookmark', color: 'teal', insert: (e, r) => insertBlock(e, r, { type: 'bookmark' }) },
  { id: 'columns', group: 'structure', icon: 'columns-2', color: 'purple', insert: (e, r) => insertContainer(e, r, columnsOf(2), 3) },
  { id: 'columns3', group: 'structure', icon: 'columns-3', color: 'purple', insert: (e, r) => insertContainer(e, r, columnsOf(3), 3) },
  { id: 'table', group: 'structure', icon: 'table', color: 'orange', insert: (e, r) => insertContainer(e, r, emptyTable(3, 3), 4) },
  { id: 'tableOfContents', group: 'structure', icon: 'table-of-contents', color: 'green', insert: (e, r) => insertBlock(e, r, { type: 'tableOfContents' }) },
  { id: 'pageLink', group: 'pages', icon: 'arrow-up-right', color: 'orange', insert: (e, r) => insertBlock(e, r, { type: 'pageLink' }) },
  {
    id: 'subpage', group: 'pages', icon: 'file-plus', color: 'green',
    insert: (e, r, host) => {
      const id = crypto.randomUUID()
      insertBlock(e, r, { type: 'pageLink', attrs: { id } })
      host?.createSubpage(id)
    },
  },
  {
    id: 'database', group: 'pages', icon: 'database', color: 'pink',
    insert: (e, r, host) => {
      const id = crypto.randomUUID()
      host?.createDatabase(id)
      insertBlock(e, r, { type: 'database', attrs: { id } })
    },
  },
  { id: 'databaseLink', group: 'pages', icon: 'table-2', color: 'pink', insert: (e, r) => insertBlock(e, r, { type: 'database' }) },
  { id: 'mention', group: 'pages', icon: 'at-sign', color: 'blue', insert: (e, r) => chain(e, r).insertContent('@').run() },
  { id: 'date', group: 'pages', icon: 'calendar', color: 'green', insert: (e, r) => chain(e, r).insertContent([dateMention(), { type: 'text', text: ' ' }]).run() },
  { id: 'ai', group: 'ai', icon: 'sparkles', color: 'purple', insert: (e, r, host) => { chain(e, r).run(); host?.askAi?.() } },
]

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export interface BlockTexts { label: string, hint: string, shortcut: string, keywords: string }

/** Accent-insensitive filter; exact shortcuts come first. */
export function filterBlocks(query: string, texts: (id: string) => BlockTexts): BlockEntry[] {
  const q = normalize(query.trim())
  if (!q) return BLOCK_ENTRIES
  const score = (entry: BlockEntry) => {
    const { label, shortcut, keywords } = texts(entry.id)
    if (normalize(shortcut) === q) return 4
    const words = normalize(`${shortcut} ${keywords}`).split(/[\s,]+/).filter(Boolean)
    if (words.includes(q)) return 3
    if (words.some(word => word.startsWith(q)) || normalize(label).startsWith(q)) return 2
    return normalize(`${label} ${keywords}`).includes(q) ? 1 : 0
  }
  return BLOCK_ENTRIES.map(entry => ({ entry, score: score(entry) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(item => item.entry)
}

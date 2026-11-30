import type { Editor, Range } from '@tiptap/core'

export type BlockGroup = 'text' | 'lists' | 'emphasis' | 'media'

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
  insert: (editor: Editor, range: Range) => void
}

const chain = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range)

/** Inserts a block at the cursor, replacing the line when the slash command was all it contained. */
function insertBlock(editor: Editor, range: Range, content: { type: string, attrs?: Record<string, unknown> }) {
  editor.chain().focus().deleteRange(range).run()
  const { $from } = editor.state.selection
  const emptyLine = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
  const at = emptyLine ? { from: $from.before(), to: $from.after() } : $from.after()
  const pos = typeof at === 'number' ? at : at.from
  editor.chain().insertContentAt(at, content).setNodeSelection(pos).run()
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
]

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export interface BlockTexts { label: string, hint: string, shortcut: string, keywords: string }

/** Accent-insensitive filter; exact shortcuts come first. */
export function filterBlocks(query: string, texts: (id: string) => BlockTexts): BlockEntry[] {
  const q = normalize(query.trim())
  if (!q) return BLOCK_ENTRIES
  const score = (entry: BlockEntry) => {
    const { label, shortcut, keywords } = texts(entry.id)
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

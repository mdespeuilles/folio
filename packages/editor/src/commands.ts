import type { Editor } from '@tiptap/core'
import { Fragment, type Node as PMNode, Slice } from '@tiptap/pm/model'
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import type { ColorToken } from './colors.ts'
import { MAX_COLUMNS } from './extensions/columns.ts'

export interface BlockRange { from: number, to: number }

/** Block actions are their own undo step, never merged with what was typed just before. */
const undoBoundary = (editor: Editor) => yUndoPluginKey.getState(editor.state)?.undoManager.stopCapturing()

/** Copies without ids: UniqueID gives the duplicates their own. */
function withoutIds(fragment: Fragment): Fragment {
  const nodes: PMNode[] = []
  fragment.forEach((node) => {
    if (node.isText) { nodes.push(node); return }
    const attrs = 'id' in node.attrs ? { ...node.attrs, id: null } : node.attrs
    nodes.push(node.type.create(attrs, withoutIds(node.content), node.marks))
  })
  return Fragment.fromArray(nodes)
}

/** Node ranges of a multi-block selection, or the single block that contains the cursor. */
export function selectedBlocks(editor: Editor): BlockRange[] {
  const { selection } = editor.state
  if (selection instanceof NodeSelection) return [{ from: selection.from, to: selection.to }]
  if (selection.ranges.length > 1 || selection.toJSON().type === 'nodeRange') {
    return selection.ranges.map(range => ({ from: range.$from.pos, to: range.$to.pos }))
  }
  const { $from } = selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name
    if (depth === 1 || name === 'listItem' || name === 'taskItem' || $from.node(depth - 1).type.name === 'column') return [{ from: $from.before(depth), to: $from.after(depth) }]
  }
  return []
}

const span = (ranges: BlockRange[]): BlockRange => ({ from: Math.min(...ranges.map(r => r.from)), to: Math.max(...ranges.map(r => r.to)) })

export function duplicateBlocks(editor: Editor, ranges: BlockRange[]) {
  if (!ranges.length) return
  undoBoundary(editor)
  const { from, to } = span(ranges)
  const { tr, doc } = editor.state
  tr.insert(to, withoutIds(doc.slice(from, to).content))
  tr.setSelection(TextSelection.near(tr.doc.resolve(to + 1)))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

export function deleteBlocks(editor: Editor, ranges: BlockRange[]) {
  if (!ranges.length) return
  undoBoundary(editor)
  let { from, to } = span(ranges)
  const { doc, tr, schema } = editor.state
  // Removing every item of a list removes the list itself.
  for (let $from = doc.resolve(from); $from.depth > 0 && from === $from.start() && to === $from.end(); $from = doc.resolve(from)) {
    from = $from.before()
    to = from + $from.parent.nodeSize
  }
  if (from === 0 && to === doc.content.size) tr.replaceWith(from, to, schema.nodes.paragraph!.create())
  else tr.delete(from, to)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size)), -1))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

export function colorBlocks(editor: Editor, ranges: BlockRange[], kind: 'blockColor' | 'blockBackground', color: ColorToken | null) {
  undoBoundary(editor)
  const { tr, doc } = editor.state
  for (const { from } of ranges) {
    const node = doc.nodeAt(from)
    if (!node || !(kind in node.attrs)) continue
    tr.setNodeAttribute(from, kind, color)
    // The first line of a callout has no handle of its own: the color of the callout replaces the one it may carry.
    if (node.type.name === 'callout' && node.firstChild?.attrs[kind]) tr.setNodeAttribute(from + 1, kind, null)
  }
  if (tr.docChanged) editor.view.dispatch(tr)
}

/** The column that contains a position, with its row. */
export function columnAt(editor: Editor, pos: number) {
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size))
  for (let depth = $pos.depth; depth > 1; depth--) {
    if ($pos.node(depth).type.name !== 'column') continue
    return { column: $pos.node(depth), columnPos: $pos.before(depth), row: $pos.node(depth - 1), rowPos: $pos.before(depth - 1), index: $pos.index(depth - 1) }
  }
  return null
}

export function addColumn(editor: Editor, pos: number) {
  const at = columnAt(editor, pos)
  if (!at || at.row.childCount >= MAX_COLUMNS) return
  undoBoundary(editor)
  const { tr, schema } = editor.state
  const after = at.columnPos + at.column.nodeSize
  tr.insert(after, schema.nodes.column!.create(null, schema.nodes.paragraph!.create()))
  tr.setSelection(TextSelection.near(tr.doc.resolve(after + 2)))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

/** Removes a column but keeps its blocks: they go to the neighbour, or back to the page when one column would be left. */
export function removeColumn(editor: Editor, pos: number) {
  const at = columnAt(editor, pos)
  if (!at) return
  undoBoundary(editor)
  const columns: PMNode[] = []
  at.row.forEach(column => columns.push(column))
  const isBlank = (node: PMNode) => node.childCount === 1 && node.firstChild!.type.name === 'paragraph' && node.firstChild!.content.size === 0
  const neighbour = at.index > 0 ? at.index - 1 : 1
  const pair = [columns[Math.min(at.index, neighbour)]!, columns[Math.max(at.index, neighbour)]!].filter((column, i, all) => !isBlank(column) || (i === 0 && all.every(isBlank)))
  const merged = pair.reduce((content, column) => content.append(column.content), Fragment.empty)
  const { tr } = editor.state
  if (columns.length <= 2) tr.replaceWith(at.rowPos, at.rowPos + at.row.nodeSize, merged)
  else {
    const kept = columns.filter((_, i) => i !== at.index).map((column, i) => (i === Math.min(at.index, neighbour) ? column.type.create({ ...column.attrs, width: null }, merged) : column.type.create({ ...column.attrs, width: null }, column.content)))
    tr.replaceWith(at.rowPos, at.rowPos + at.row.nodeSize, at.row.type.create(at.row.attrs, kept))
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at.rowPos + 1, tr.doc.content.size))))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

export const TURN_INTO = ['paragraph', 'heading1', 'heading2', 'heading3', 'bulletList', 'orderedList', 'taskList', 'details', 'blockquote', 'callout', 'codeBlock'] as const
export type TurnIntoTarget = (typeof TURN_INTO)[number]
const CONVERTIBLE = new Set(['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'details', 'callout', 'codeBlock'])

export const canTurnInto = (editor: Editor, ranges: BlockRange[]) =>
  ranges.length > 0 && ranges.every(({ from }) => CONVERTIBLE.has(editor.state.doc.nodeAt(from)?.type.name ?? ''))

/** What a block keeps when it changes type: its id (links to it stay valid) and its colors. */
const kept = ({ attrs }: PMNode) => ({ id: attrs.id ?? null, blockColor: attrs.blockColor ?? null, blockBackground: attrs.blockBackground ?? null })

/** Flattens a block to the plain text blocks it contains; non-text blocks (images, equations…) are kept as they are. */
function flatten(node: PMNode): PMNode[] {
  const { paragraph, codeBlock } = node.type.schema.nodes
  if (node.type === codeBlock) {
    return node.textContent.split('\n').map(line => paragraph!.create(null, line ? node.type.schema.text(line) : null))
  }
  if (node.isTextblock && node.type.name !== 'image') return [paragraph!.create(kept(node), node.content)]
  if (node.isLeaf || node.type.name === 'image') return [node]
  const out: PMNode[] = []
  node.forEach(child => out.push(...flatten(child)))
  const { blockColor, blockBackground } = node.attrs
  if (node.type.name !== 'callout' || !(blockColor || blockBackground) || out[0]?.type !== paragraph) return out
  const [first, ...rest] = out
  return [paragraph!.create({ ...first!.attrs, blockColor: first!.attrs.blockColor ?? blockColor, blockBackground: first!.attrs.blockBackground ?? blockBackground }, first!.content), ...rest]
}

function build(blocks: PMNode[], target: TurnIntoTarget): PMNode[] {
  const schema = blocks[0]!.type.schema
  const n = schema.nodes
  const isText = (node: PMNode) => node.type.name === 'paragraph'
  const perBlock = (make: (node: PMNode) => PMNode) => blocks.map(node => (isText(node) ? make(node) : node))
  const list = (listType: string, itemType: string) => [
    n[listType]!.create(null, blocks.map(node => n[itemType]!.create(null, isText(node) ? node : [n.paragraph!.create(), node]))),
  ]
  switch (target) {
    case 'paragraph': return blocks
    case 'heading1': return perBlock(node => n.heading!.create({ ...kept(node), level: 1 }, node.content))
    case 'heading2': return perBlock(node => n.heading!.create({ ...kept(node), level: 2 }, node.content))
    case 'heading3': return perBlock(node => n.heading!.create({ ...kept(node), level: 3 }, node.content))
    case 'bulletList': return list('bulletList', 'listItem')
    case 'orderedList': return list('orderedList', 'listItem')
    case 'taskList': return list('taskList', 'taskItem')
    case 'blockquote': return [n.blockquote!.create(null, blocks)]
    case 'callout': {
      const [first, ...rest] = blocks
      if (!isText(first!)) return [n.callout!.create(null, blocks)]
      const { blockColor, blockBackground } = first!.attrs
      const line = n.paragraph!.create({ id: first!.attrs.id }, first!.content)
      return [n.callout!.create({ blockColor, blockBackground }, [line, ...rest])]
    }
    case 'details': {
      const [first, ...rest] = blocks
      const summary = n.detailsSummary!.create(null, isText(first!) ? first!.content : null)
      const body = isText(first!) ? rest : blocks
      return [n.details!.create({ open: true }, [summary, n.detailsContent!.create(null, body.length ? body : n.paragraph!.create())])]
    }
    case 'codeBlock': {
      const text = blocks.filter(isText).map(node => node.textBetween(0, node.content.size, '\n', '\n')).join('\n')
      return [n.codeBlock!.create({ id: blocks.find(isText)?.attrs.id ?? null }, text ? schema.text(text) : null), ...blocks.filter(node => !isText(node))]
    }
  }
}

/** Converts blocks. Items taken out of a list split that list around them. */
export function turnInto(editor: Editor, ranges: BlockRange[], target: TurnIntoTarget) {
  if (!canTurnInto(editor, ranges)) return
  undoBoundary(editor)
  let { from, to } = span(ranges)
  const { doc, tr } = editor.state
  const blocks: PMNode[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (pos < from) return true
    blocks.push(...flatten(node))
    return false
  })
  if (!blocks.length) return
  let replacement = build(blocks, target)

  const $from = doc.resolve(from)
  const list = $from.parent
  if (['bulletList', 'orderedList', 'taskList'].includes(list.type.name)) {
    const start = $from.start()
    const before = list.content.cut(0, from - start)
    const after = list.content.cut(to - start)
    const isSameList = replacement.length === 1 && replacement[0]!.type === list.type
    if (isSameList) return
    replacement = [
      ...(before.size ? [list.type.create(list.attrs, before)] : []),
      ...replacement,
      ...(after.size ? [list.type.create({ ...list.attrs, id: null }, after)] : []),
    ]
    from = $from.before()
    to = from + list.nodeSize
    moveCursorAfter(tr, from, to, replacement, before.size ? 1 : 0)
  }
  else {
    moveCursorAfter(tr, from, to, replacement, 0)
  }
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

function moveCursorAfter(tr: Transaction, from: number, to: number, nodes: PMNode[], index: number) {
  tr.replaceRange(from, to, new Slice(Fragment.fromArray(nodes), 0, 0))
  const start = from + nodes.slice(0, index).reduce((size, node) => size + node.nodeSize, 0)
  const $pos = tr.doc.resolve(Math.min(start + nodes[index]!.nodeSize, tr.doc.content.size))
  tr.setSelection(TextSelection.near($pos, -1))
}

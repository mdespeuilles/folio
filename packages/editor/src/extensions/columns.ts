import { mergeAttributes, Node } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { lineStart } from './line-start.ts'

export const MAX_COLUMNS = 5
const MIN_SHARE = 0.15

const toWidth = (value: string | null) => {
  const width = Number(value)
  return value && Number.isFinite(width) && width >= 0.1 && width <= 10 ? Math.round(width * 1000) / 1000 : null
}

/** One column. `width` is its share of the row, relative to 1; null is an equal share. */
export const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  selectable: false,
  addAttributes: () => ({
    width: {
      default: null,
      parseHTML: (el: HTMLElement) => toWidth(el.getAttribute('data-width')),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.width ? { 'data-width': attrs.width, 'style': `flex-grow: ${attrs.width}` } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-type="column"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'column' }, HTMLAttributes), 0],
  renderMarkdown: (node, h) => `<!-- column${node.attrs?.width ? ` ${node.attrs.width}` : ''} -->\n\n${h.renderChildren(node.content ?? [], '\n\n')}`,
})

/** Draws a gutter between columns; dragging it resizes both neighbours, in one step of the history. */
const gutters = new PluginKey('columnGutters')

function startResize(view: EditorView, gutter: HTMLElement, event: PointerEvent) {
  const left = gutter.previousElementSibling as HTMLElement | null
  const right = gutter.nextElementSibling as HTMLElement | null
  if (!view.editable || event.button !== 0 || !left || !right) return
  event.preventDefault()
  const widths = [left.getBoundingClientRect().width, right.getBoundingClientRect().width] as const
  const shares = [left, right].map(el => Number(el.dataset.width ?? 1)) as [number, number]
  const total = shares[0] + shares[1]
  let ratio = widths[0] / (widths[0] + widths[1])
  gutter.setPointerCapture(event.pointerId)
  gutter.classList.add('is-dragging')
  const onMove = (e: PointerEvent) => {
    ratio = Math.min(Math.max((widths[0] + e.clientX - event.clientX) / (widths[0] + widths[1]), MIN_SHARE), 1 - MIN_SHARE)
    left.style.flexGrow = String(total * ratio)
    right.style.flexGrow = String(total * (1 - ratio))
  }
  const stop = (e: PointerEvent) => {
    gutter.removeEventListener('pointermove', onMove)
    gutter.removeEventListener('pointerup', stop)
    gutter.removeEventListener('pointercancel', stop)
    gutter.classList.remove('is-dragging')
    if (e.type === 'pointerup') applyWidths(view, gutter, total * ratio, total * (1 - ratio))
  }
  gutter.addEventListener('pointermove', onMove)
  gutter.addEventListener('pointerup', stop)
  gutter.addEventListener('pointercancel', stop)
}

function applyWidths(view: EditorView, gutter: HTMLElement, left: number, right: number) {
  const $pos = view.state.doc.resolve(view.posAtDOM(gutter, 0))
  const index = $pos.index()
  if ($pos.parent.type.name !== 'columns' || index < 1) return
  const before = $pos.pos - $pos.parent.child(index - 1).nodeSize
  const round = (value: number) => Math.round(value * 1000) / 1000
  view.dispatch(view.state.tr.setNodeAttribute(before, 'width', round(left)).setNodeAttribute($pos.pos, 'width', round(right)))
}

function nudge(view: EditorView, gutter: HTMLElement, event: KeyboardEvent) {
  const step = { ArrowLeft: -0.05, ArrowRight: 0.05 }[event.key]
  const [left, right] = [gutter.previousElementSibling, gutter.nextElementSibling] as (HTMLElement | null)[]
  if (!step || !left || !right || !view.editable) return
  event.preventDefault()
  event.stopPropagation()
  const shares = [left, right].map(el => Number(el.dataset.width ?? 1)) as [number, number]
  const total = shares[0] + shares[1]
  const ratio = Math.min(Math.max(shares[0] / total + step, MIN_SHARE), 1 - MIN_SHARE)
  applyWidths(view, gutter, total * ratio, total * (1 - ratio))
}

/** Two to five columns side by side, stacked on small screens. Markdown: plain content between HTML comments. */
export const Columns = Node.create<{ resizeLabel: string }>({
  name: 'columns',
  group: 'block',
  // Not `column{2,5}`: two people removing columns at the same time could leave one, and Yjs drops the nodes that break the schema.
  content: 'column+',
  isolating: true,
  addOptions: () => ({ resizeLabel: '' }),
  parseHTML: () => [{ tag: 'div[data-type="columns"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'columns' }, HTMLAttributes), 0],
  addProseMirrorPlugins() {
    const { resizeLabel } = this.options
    if (typeof document === 'undefined') return []
    return [new Plugin({
      key: gutters,
      // A row left with one column goes back to plain blocks. Local changes only: every tab would otherwise write its own.
      appendTransaction(transactions, _before, state) {
        if (!transactions.some(tr => tr.docChanged) || transactions.some(tr => tr.getMeta('y-sync$'))) return null
        const rows: { pos: number, size: number, column: PMNode }[] = []
        state.doc.descendants((node, pos) => {
          if (node.type.name === 'columns' && node.childCount === 1) rows.push({ pos, size: node.nodeSize, column: node.firstChild! })
          return !node.isTextblock
        })
        if (!rows.length) return null
        const { tr } = state
        for (const { pos, size, column } of rows.reverse()) tr.replaceWith(pos, pos + size, column.content)
        return tr
      },
      props: {
        decorations(state) {
          const found: Decoration[] = []
          state.doc.descendants((node, pos) => {
            if (node.isTextblock) return false
            if (node.type.name !== 'columns') return true
            node.forEach((_column, offset, index) => {
              if (!index) return
              found.push(Decoration.widget(pos + 1 + offset, (view) => {
                const gutter = document.createElement('div')
                gutter.className = 'folio-gutter'
                gutter.contentEditable = 'false'
                gutter.tabIndex = view.editable ? 0 : -1
                gutter.setAttribute('role', 'separator')
                gutter.setAttribute('aria-orientation', 'vertical')
                gutter.setAttribute('aria-label', resizeLabel)
                gutter.addEventListener('mousedown', e => e.preventDefault())
                gutter.addEventListener('pointerdown', e => startResize(view, gutter, e))
                gutter.addEventListener('keydown', e => nudge(view, gutter, e))
                return gutter
              }, { side: -1, key: 'folio-gutter', ignoreSelection: true, stopEvent: () => true }))
            })
            return true
          })
          return DecorationSet.create(state.doc, found)
        },
      },
    })]
  },
  markdownTokenName: 'columns',
  markdownTokenizer: {
    name: 'columns',
    level: 'block',
    start: lineStart(/<!-- columns -->/),
    tokenize(src, _tokens, lexer) {
      const open = /^<!-- columns -->[^\S\n]*\n/.exec(src)
      if (!open) return undefined
      // Walk to the matching end: columns can be nested.
      const marks = /^<!-- (\/?columns|column(?: [\d.]+)?) -->[^\S\n]*$/gm
      marks.lastIndex = open[0].length
      const starts: { width: string | null, mark: number, from: number, to: number }[] = []
      let depth = 1
      for (let mark = marks.exec(src); mark; mark = marks.exec(src)) {
        if (mark[1] === 'columns') { depth++; continue }
        if (mark[1] === '/columns') depth--
        else if (depth > 1) continue
        if (depth <= 1) {
          const last = starts.at(-1)
          if (last && last.to < 0 && (depth === 0 || mark[1] !== '/columns')) last.to = mark.index
        }
        if (depth === 0) {
          const end = mark.index + mark[0].length
          // Content before the first column belongs to none: never dropped silently.
          if (!starts.length || src.slice(open[0].length, starts[0]!.mark).trim()) return undefined
          return {
            type: 'columns',
            raw: src.slice(0, end) + (src[end] === '\n' ? '\n' : ''),
            columns: starts.map(({ width, from, to }) => ({ width: toWidth(width), tokens: lexer.blockTokens(src.slice(from, to).trim()) })),
          }
        }
        if (mark[1]!.startsWith('column') && mark[1] !== 'columns') starts.push({ width: mark[1]!.split(' ')[1] ?? null, mark: mark.index, from: mark.index + mark[0].length, to: -1 })
      }
      return undefined
    },
  },
  parseMarkdown: (token, h) => {
    const columns = (token as unknown as { columns: { width: number | null, tokens: Parameters<typeof h.parseChildren>[0] }[] }).columns
    return h.createNode('columns', {}, columns.map(({ width, tokens }) => {
      const content = h.parseChildren(tokens)
      return h.createNode('column', { width }, content.length ? content : [{ type: 'paragraph' }])
    }))
  },
  renderMarkdown: (node, h) => `<!-- columns -->\n\n${h.renderChildren(node.content ?? [], '\n\n')}\n\n<!-- /columns -->`,
})

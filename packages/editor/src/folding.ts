import type { Editor } from '@tiptap/core'
import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

interface Section { id: string, pos: number, node: PMNode, from: number, to: number }
interface FoldState { folded: Set<string>, sections: Section[], decorations: DecorationSet }
export interface FoldingOptions {
  /** Folded headings when the page opens. */
  initial: string[]
  onChange: (folded: string[]) => void
  labels: { fold: string, unfold: string }
}

export const foldingKey = new PluginKey<FoldState>('folding')

/** What each heading holds: the blocks that follow it, up to the next heading of the same level or above. */
export function headingSections(doc: PMNode): Section[] {
  const sections: Section[] = []
  const scan = (parent: PMNode, start: number) => {
    const open: Section[] = []
    parent.forEach((node, offset) => {
      const pos = start + offset
      if (node.type.name === 'heading') {
        while (open.length && open.at(-1)!.node.attrs.level >= node.attrs.level) open.pop()!.to = pos
        if (node.attrs.id) {
          const section = { id: node.attrs.id as string, pos, node, from: pos + node.nodeSize, to: -1 }
          sections.push(section)
          open.push(section)
        }
      }
      else if (node.type.name === 'columns') node.forEach((column, at) => scan(column, pos + 2 + at))
    })
    open.forEach((section) => { section.to = start + parent.content.size })
  }
  scan(doc, 0)
  return sections.filter(section => section.to > section.from)
}

const foldedAt = (state: FoldState, pos: number) => state.sections.filter(section => state.folded.has(section.id) && pos >= section.from && pos < section.to)
const nextBlockId = (doc: PMNode, pos: number) => doc.resolve(pos).nodeAfter?.attrs.id as string | undefined

function toggle(view: EditorView, id: string) {
  const state = foldingKey.getState(view.state)!
  const section = state.sections.find(item => item.id === id)
  if (!section) return
  const { tr } = view.state
  const { from, to } = view.state.selection
  // The cursor never stays in what disappears.
  if (!state.folded.has(id) && to > section.from && from < section.to) tr.setSelection(TextSelection.create(tr.doc, section.from - 1))
  view.dispatch(tr.setMeta(foldingKey, { toggle: id }).setMeta('addToHistory', false))
}

/** Unfolds whatever hides a block: link to a block, table of contents. */
export function revealBlock(editor: Editor, id: string) {
  const state = foldingKey.getState(editor.state)
  if (!state) return
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.attrs.id === id) at = pos
    return at < 0
  })
  const hiding = at < 0 ? [] : foldedAt(state, at)
  if (hiding.length) editor.view.dispatch(editor.state.tr.setMeta(foldingKey, { unfold: hiding.map(section => section.id) }).setMeta('addToHistory', false))
}

/** Headings fold like sections. A personal view, kept in the browser: it changes nothing for the other readers. */
export const Folding = Extension.create<FoldingOptions>({
  name: 'folding',
  addOptions: () => ({ initial: [], onChange: () => {}, labels: { fold: '', unfold: '' } }),
  addProseMirrorPlugins() {
    const { initial, onChange, labels } = this.options

    const decorate = (doc: PMNode, folded: Set<string>, sections: Section[]) => {
      const list: Decoration[] = []
      for (const section of sections) {
        const isFolded = folded.has(section.id)
        list.push(Decoration.widget(section.pos + 1, (view) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'folio-fold'
          button.contentEditable = 'false'
          button.setAttribute('aria-expanded', String(!isFolded))
          button.setAttribute('aria-label', isFolded ? labels.unfold : labels.fold)
          button.addEventListener('mousedown', event => event.preventDefault())
          button.addEventListener('click', () => toggle(view, section.id))
          return button
        }, { side: -1, key: `fold-${section.id}-${isFolded}`, ignoreSelection: true, stopEvent: () => true }))
        if (!isFolded) continue
        doc.nodesBetween(section.from, section.to, (node, pos) => {
          if (pos < section.from) return true
          list.push(Decoration.node(pos, pos + node.nodeSize, { class: 'folio-folded' }))
          return false
        })
      }
      return DecorationSet.create(doc, list)
    }
    const build = (doc: PMNode, folded: Set<string>): FoldState => {
      const sections = headingSections(doc)
      return { folded, sections, decorations: decorate(doc, folded, sections) }
    }

    return [new Plugin<FoldState>({
      key: foldingKey,
      state: {
        init: (_config, state) => build(state.doc, new Set(initial)),
        apply(tr, previous, before: EditorState) {
          const meta = tr.getMeta(foldingKey) as { toggle?: string, unfold?: string[] } | undefined
          let folded = previous.folded
          const change = (edit: (next: Set<string>) => void) => { folded = new Set(folded); edit(folded) }
          if (meta?.toggle) change(next => (next.has(meta.toggle!) ? next.delete(meta.toggle!) : next.add(meta.toggle!)))
          if (meta?.unfold) change(next => meta.unfold!.forEach(id => next.delete(id)))
          if (!tr.docChanged && folded === previous.folded && !tr.selectionSet) return previous
          let next = tr.docChanged ? build(tr.doc, folded) : folded === previous.folded ? previous : build(tr.doc, folded)

          const reveal = new Set<string>()
          // The cursor moved into a folded section.
          if (tr.selection.empty && (tr.selectionSet || tr.docChanged) && !tr.getMeta('y-sync$')) foldedAt(next, tr.selection.from).forEach(section => reveal.add(section.id))
          // A heading dropped elsewhere would hide the blocks of its new place.
          if (tr.docChanged && tr.getMeta('uiEvent') === 'drop') {
            for (const section of next.sections.filter(item => folded.has(item.id))) {
              const old = previous.sections.find(item => item.id === section.id)
              if (!old || nextBlockId(before.doc, old.from) !== nextBlockId(tr.doc, section.from)) reveal.add(section.id)
            }
          }
          if (reveal.size) next = build(tr.doc, new Set([...folded].filter(id => !reveal.has(id))))
          return next
        },
      },
      props: { decorations: state => foldingKey.getState(state)?.decorations },
      view: () => ({
        update(view, before) {
          const folded = foldingKey.getState(view.state)!.folded
          if (folded !== foldingKey.getState(before)?.folded) onChange([...folded])
        },
      }),
    })]
  },
})

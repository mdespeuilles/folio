import { type BlockRange, canDropBeside, dropBeside, selectedBlocks, type SideTarget } from '@folio/editor'
import { Extension } from '@tiptap/core'
import { isNodeRangeSelection } from '@tiptap/extension-node-range'
import { type NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/vue-3'

const EDGE = 0.18

/** Blocks being dragged by their handle. The browser may change the selection during the drag: the dragged block itself is remembered apart. */
export function draggedBlocks(editor: Editor): BlockRange[] {
  const { view, state } = editor
  const node = (view.dragging as { node?: NodeSelection } | null)?.node
  if (!node) return view.dragging && isNodeRangeSelection(state.selection) ? selectedBlocks(editor) : []
  // Moved meanwhile by someone else: the drag no longer points at it.
  const current = state.doc.resolve(Math.min(node.from, state.doc.content.size)).nodeAfter
  return current?.eq(node.node) ? [{ from: node.from, to: node.to }] : []
}

/** Dropping a block on the right of another one makes columns. A vertical line shows where. */
export const SideDrop = Extension.create({
  name: 'sideDrop',
  priority: 200,
  addProseMirrorPlugins() {
    const editor = this.editor as Editor
    let target: SideTarget | null = null
    let line: HTMLElement | null = null

    const clear = (view: EditorView) => {
      target = null
      line?.remove()
      line = null
      view.dom.classList.remove('is-side-drop')
    }
    const rectAt = (view: EditorView, pos: number) => {
      const dom = view.nodeDOM(pos)
      return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null
    }
    const inEdge = (rect: DOMRect, event: DragEvent) =>
      event.clientY >= rect.top && event.clientY <= rect.bottom && event.clientX <= rect.right && event.clientX >= rect.right - Math.min(120, rect.width * EDGE)

    function find(view: EditorView, event: DragEvent): { target: SideTarget, rect: DOMRect } | null {
      let found: { target: SideTarget, rect: DOMRect } | null = null
      view.state.doc.forEach((node, pos) => {
        if (found) return
        const rect = rectAt(view, pos)
        if (!rect || event.clientY < rect.top || event.clientY > rect.bottom) return
        if (node.type.name !== 'columns') {
          if (inEdge(rect, event)) found = { target: { pos, kind: 'block' }, rect }
          return
        }
        node.forEach((_column, offset) => {
          const at = pos + 1 + offset
          const box = rectAt(view, at)
          if (box && inEdge(box, event)) found = { target: { pos: at, kind: 'column' }, rect: box }
        })
      })
      return found
    }

    return [new Plugin({
      key: new PluginKey('sideDrop'),
      props: {
        handleDOMEvents: {
          dragover(view, event) {
            const found = view.dragging && view.editable ? find(view, event) : null
            if (!found || !canDropBeside(editor, draggedBlocks(editor), found.target)) { clear(view); return false }
            target = found.target
            line ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'folio-side-line' }))
            Object.assign(line.style, { left: `${found.rect.right}px`, top: `${found.rect.top}px`, height: `${found.rect.height}px` })
            view.dom.classList.add('is-side-drop')
            return false
          },
          dragleave(view, event) {
            if (!(event.relatedTarget instanceof Node) || !view.dom.contains(event.relatedTarget)) clear(view)
            return false
          },
          drop(view, event) {
            const at = target
            clear(view)
            if (!at || !view.dragging) return false
            event.preventDefault()
            const blocks = draggedBlocks(editor)
            view.dragging = null
            dropBeside(editor, blocks, at)
            return true
          },
        },
      },
      view: (view) => {
        const onEnd = () => clear(view)
        window.addEventListener('dragend', onEnd)
        return { destroy: () => { window.removeEventListener('dragend', onEnd); clear(view) } }
      },
    })]
  },
})

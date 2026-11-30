import { NodeRangeSelection } from '@tiptap/extension-node-range'
import type { Editor } from '@tiptap/vue-3'

/** Click and drag from the margins of the page selects whole blocks. */
export function useMarginSelection(getEditor: () => Editor | undefined) {
  let startY = 0
  let active = false

  const blockAt = (editor: Editor, y: number): number | null => {
    const { left, right } = editor.view.dom.getBoundingClientRect()
    const at = editor.view.posAtCoords({ left: Math.min(left + 60, right - 4), top: y })
    return at ? at.pos : null
  }
  const onMove = (event: MouseEvent) => {
    const editor = getEditor()
    if (!editor || (!active && Math.abs(event.clientY - startY) < 6)) return
    const from = blockAt(editor, startY)
    const to = blockAt(editor, event.clientY)
    if (from === null || to === null) return
    active = true
    event.preventDefault()
    const { state, view } = editor
    view.dispatch(state.tr.setSelection(NodeRangeSelection.create(state.doc, from, to)))
  }
  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    if (active) getEditor()?.view.focus()
    active = false
  }
  return (event: MouseEvent) => {
    const editor = getEditor()
    const target = event.target as HTMLElement
    if (!editor || event.button !== 0 || editor.view.dom.contains(target) || target.closest('button, a, input, textarea, [role="menu"]')) return
    startY = event.clientY
    event.preventDefault()
    editor.commands.blur()
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }
}

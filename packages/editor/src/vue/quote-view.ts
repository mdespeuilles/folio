import type { NodeViewRendererProps } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { NodeView } from '@tiptap/pm/view'

/** Quote with the field of its source below. The field shows when it has a text, or when asked from the block menu. */
export const quoteView = (labels: { source: string, placeholder: string }) => ({ node, editor, getPos }: NodeViewRendererProps): NodeView => {
  let current = node
  const dom = document.createElement('blockquote')
  const contentDOM = document.createElement('div')
  const input = document.createElement('input')
  input.className = 'folio-quote-source'
  input.maxLength = 300
  input.placeholder = labels.placeholder
  input.setAttribute('aria-label', labels.source)
  input.contentEditable = 'false'
  dom.append(contentDOM, input)

  const save = () => {
    const pos = getPos()
    const source = input.value.trim() || null
    if (typeof pos !== 'number' || source === current.attrs.source) return
    editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'source', source))
  }
  const render = (next: PMNode) => {
    current = next
    for (const [name, value] of [['data-id', next.attrs.id], ['data-block-color', next.attrs.blockColor], ['data-block-background', next.attrs.blockBackground], ['data-source', next.attrs.source]] as const) {
      if (value) dom.setAttribute(name, value)
      else dom.removeAttribute(name)
    }
    input.readOnly = !editor.isEditable
    if (document.activeElement !== input) {
      input.value = next.attrs.source ?? ''
      input.hidden = !next.attrs.source
    }
  }
  input.addEventListener('blur', () => { save(); input.hidden = !input.value.trim() })
  input.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Escape') input.value = current.attrs.source ?? ''
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    save()
    const pos = getPos()
    if (typeof pos === 'number') editor.chain().focus(event.key === 'Enter' ? pos + current.nodeSize : pos + current.nodeSize - 2).run()
  })
  // Asked from the block menu.
  dom.addEventListener('folio-edit-source', () => {
    input.hidden = false
    input.focus()
  })
  render(node)
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== current.type) return false
      render(next)
      return true
    },
    stopEvent: event => event.target === input,
    ignoreMutation: mutation => mutation.type !== 'selection' && (mutation.target === input || mutation.target === dom),
  }
}

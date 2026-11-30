import { mergeAttributes, Node } from '@tiptap/core'

export const FILE_SCHEME = 'folio-file:'

/** The document only stores the id of a `files` row. `sourceUrl` is an external image still waiting to be imported. */
export const ImageBlock = Node.create({
  name: 'image',
  group: 'block',
  content: 'inline*',
  isolating: true,
  draggable: true,
  addAttributes: () => ({
    fileId: {
      default: null,
      parseHTML: (el: HTMLElement) => el.getAttribute('data-file-id'),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.fileId ? { 'data-file-id': attrs.fileId } : {}),
    },
    sourceUrl: {
      default: null,
      parseHTML: (el: HTMLElement) => {
        const src = (el.matches('img') ? el : el.querySelector('img'))?.getAttribute('src') ?? el.getAttribute('data-source-url')
        return src && /^(?:https?:|data:image\/)/.test(src) ? src : null
      },
      renderHTML: (attrs: Record<string, unknown>) => (attrs.sourceUrl ? { 'data-source-url': attrs.sourceUrl } : {}),
    },
  }),
  parseHTML: () => [
    { tag: 'figure[data-type="image"]', contentElement: 'figcaption' },
    { tag: 'img[src]' },
  ],
  renderHTML: ({ HTMLAttributes }) => ['figure', mergeAttributes({ 'data-type': 'image' }, HTMLAttributes), ['figcaption', 0]],
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection
        if ($from.parent.type.name !== this.name) return false
        const after = $from.after()
        return editor.chain().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run()
      },
    }
  },
  markdownTokenName: 'image',
  parseMarkdown: (token, h) => {
    const href = String(token.href ?? '')
    const caption = String(token.text ?? '')
    const attrs = href.startsWith(FILE_SCHEME) ? { fileId: href.slice(FILE_SCHEME.length) } : { sourceUrl: href || null }
    return h.createNode('image', attrs, caption ? [h.createTextNode(caption)] : [])
  },
  renderMarkdown: (node) => {
    const caption = (node.content ?? []).map(child => child.text ?? '').join('').replace(/[[\]\\]/g, '\\$&')
    return `![${caption}](${node.attrs?.fileId ? FILE_SCHEME + node.attrs.fileId : node.attrs?.sourceUrl ?? ''})`
  },
})

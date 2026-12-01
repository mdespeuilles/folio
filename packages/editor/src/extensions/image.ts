import { mergeAttributes, Node } from '@tiptap/core'
import { formatCrop, parseCrop, parseImageWidth } from '../crop.ts'

export const FILE_SCHEME = 'folio-file:'

const toCrop = (value: unknown) => {
  const crop = parseCrop(value)
  return crop && formatCrop(crop)
}

/** Markdown keeps size and crop in the image title: `![caption](folio-file:id "width=400 crop=0,0,0.5,1,1.2")`. */
function displayFromTitle(title: unknown): { width?: number, crop?: string } {
  const match = /^(?:width=(\d+))? ?(?:crop=([\d.,]+))?$/.exec(typeof title === 'string' ? title : '')
  const width = parseImageWidth(match?.[1] ?? null)
  const crop = toCrop(match?.[2])
  return { ...(width ? { width } : {}), ...(crop ? { crop } : {}) }
}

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
    /** Displayed width in CSS pixels; null keeps the natural size. Never wider than the page. */
    width: {
      default: null,
      parseHTML: (el: HTMLElement) => parseImageWidth(el.getAttribute('data-width')),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.width ? { 'data-width': attrs.width } : {}),
    },
    /** Visible part (see crop.ts). The stored file is never altered. */
    crop: {
      default: null,
      parseHTML: (el: HTMLElement) => toCrop(el.getAttribute('data-crop')),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.crop ? { 'data-crop': attrs.crop } : {}),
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
    return h.createNode('image', { ...attrs, ...displayFromTitle(token.title) }, caption ? [h.createTextNode(caption)] : [])
  },
  renderMarkdown: (node) => {
    const caption = (node.content ?? []).map(child => child.text ?? '').join('').replace(/[[\]\\]/g, '\\$&')
    const { fileId, sourceUrl, width, crop } = node.attrs ?? {}
    const title = [width && `width=${width}`, crop && `crop=${crop}`].filter(Boolean).join(' ')
    return `![${caption}](${fileId ? FILE_SCHEME + fileId : sourceUrl ?? ''}${title ? ` "${title}"` : ''})`
  },
})

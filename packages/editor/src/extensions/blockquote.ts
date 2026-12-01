import type { JSONContent } from '@tiptap/core'
import { Blockquote as BaseBlockquote } from '@tiptap/extension-blockquote'

const SOURCE_MARK = '— '
const MAX_SOURCE = 300

const plainText = (node: JSONContent | undefined): string | null =>
  node?.type === 'paragraph' && node.content?.every(child => child.type === 'text' && !child.marks?.length) ? node.content.map(child => child.text ?? '').join('') : null

/**
 * Quote with an optional source. The source is an attribute rather than a child: two people adding one
 * at the same time could otherwise break the content rule, and Yjs would drop the whole quote.
 */
export const Blockquote = BaseBlockquote.extend({
  addAttributes: () => ({
    source: {
      default: null,
      parseHTML: (el: HTMLElement) => el.getAttribute('data-source')?.slice(0, MAX_SOURCE) || null,
      renderHTML: (attrs: Record<string, unknown>) => (attrs.source ? { 'data-source': attrs.source } : {}),
    },
  }),
  // Markdown: last paragraph of the quote, after an em dash.
  parseMarkdown: (token, h) => {
    const content = (h.parseBlockChildren ?? h.parseChildren)(token.tokens ?? [])
    const last = content.length > 1 ? plainText(content.at(-1)) : null
    if (!last?.startsWith(SOURCE_MARK) || last.length > MAX_SOURCE) return h.createNode('blockquote', undefined, content)
    return h.createNode('blockquote', { source: last.slice(SOURCE_MARK.length).trim() || null }, content.slice(0, -1))
  },
  renderMarkdown: (node, h) => {
    const body = h.renderChildren(node.content ?? [], '\n\n')
    const source = node.attrs?.source ? `\n\n${SOURCE_MARK}${String(node.attrs.source).replace(/\s+/g, ' ')}` : ''
    return (body + source).split('\n').map(line => (line.trim() ? `> ${line}` : '>')).join('\n')
  },
})

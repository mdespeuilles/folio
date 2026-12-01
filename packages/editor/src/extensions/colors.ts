import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import { isColorToken } from '../colors.ts'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    folioColors: {
      setTextColor: (color: string | null) => ReturnType
      setHighlightColor: (color: string | null) => ReturnType
    }
  }
}

const token = (value: string | null) => (isColorToken(value) ? value : null)

/** Inline text color. Markdown has no equivalent: serialized as an HTML span. */
export const TextColor = Mark.create({
  name: 'textColor',
  addAttributes: () => ({
    color: {
      default: null,
      parseHTML: (el: HTMLElement) => token(el.getAttribute('data-text-color')),
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-text-color': attrs.color }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-text-color]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', HTMLAttributes, 0],
  renderMarkdown: (node, h) => `<span data-text-color="${node.attrs?.color}">${h.renderChildren(node)}</span>`,
  // Read without a DOM: the server has none.
  markdownTokenName: 'textColor',
  parseMarkdown: (tok, h) => h.applyMark('textColor', h.parseInline(tok.tokens ?? []), { color: tok.color }),
  markdownTokenizer: {
    name: 'textColor',
    level: 'inline',
    start: src => src.indexOf('<span data-text-color="'),
    tokenize(src, _tokens, lexer) {
      const match = /^<span data-text-color="([a-z]+)">([\s\S]*?)<\/span>/.exec(src)
      if (!match || !isColorToken(match[1])) return undefined
      return { type: 'textColor', raw: match[0], text: match[2]!, color: match[1], tokens: lexer.inlineTokens(match[2]!) }
    },
  },
  addCommands() {
    return {
      setTextColor: color => ({ commands }) => (color ? commands.setMark(this.name, { color }) : commands.unsetMark(this.name)),
      setHighlightColor: color => ({ commands }) => (color ? commands.setMark('highlight', { color }) : commands.unsetMark('highlight')),
    }
  },
})

/** Highlight: `==text==` in Markdown, or an HTML mark when it carries another color than the default yellow. */
export const Highlight = Mark.create({
  name: 'highlight',
  addAttributes: () => ({
    color: {
      default: 'yellow',
      parseHTML: (el: HTMLElement) => token(el.getAttribute('data-highlight')) ?? 'yellow',
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-highlight': attrs.color }),
    },
  }),
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', mergeAttributes(HTMLAttributes), 0],
  addKeyboardShortcuts() {
    return { 'Mod-Shift-h': () => this.editor.commands.toggleMark(this.name) }
  },
  renderMarkdown: (node, h) => {
    const content = h.renderChildren(node)
    const color = node.attrs?.color ?? 'yellow'
    return color === 'yellow' ? `==${content}==` : `<mark data-highlight="${color}">${content}</mark>`
  },
  parseMarkdown: (tok, h) => h.applyMark('highlight', h.parseInline(tok.tokens ?? []), tok.color ? { color: tok.color } : undefined),
  markdownTokenizer: {
    name: 'highlight',
    level: 'inline',
    start: src => src.search(/==|<mark data-highlight="/),
    tokenize(src, _tokens, lexer) {
      const html = /^<mark data-highlight="([a-z]+)">([\s\S]*?)<\/mark>/.exec(src)
      if (html && isColorToken(html[1])) return { type: 'highlight', raw: html[0], text: html[2]!, color: html[1], tokens: lexer.inlineTokens(html[2]!) }
      const match = /^==(?!\s)([^=]*[^=\s])==/.exec(src)
      if (!match) return undefined
      return { type: 'highlight', raw: match[0], text: match[1]!, tokens: lexer.inlineTokens(match[1]!) }
    },
  },
})

/** Text and background color of a whole block. */
export const BlockColor = Extension.create({
  name: 'blockColor',
  addGlobalAttributes() {
    const attribute = (dataName: string, attr: string) => ({
      default: null,
      parseHTML: (el: HTMLElement) => token(el.getAttribute(dataName)),
      renderHTML: (attrs: Record<string, unknown>) => (attrs[attr] ? { [dataName]: attrs[attr] } : {}),
    })
    return [{
      types: ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'details', 'callout'],
      attributes: {
        blockColor: attribute('data-block-color', 'blockColor'),
        blockBackground: attribute('data-block-background', 'blockBackground'),
      },
    }]
  },
})

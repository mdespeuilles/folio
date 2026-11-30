import { mergeAttributes, Node } from '@tiptap/core'

/** Block equation; the LaTeX source is the only stored data. */
export const Equation = Node.create({
  name: 'equation',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    latex: {
      default: '',
      parseHTML: (el: HTMLElement) => el.getAttribute('data-latex') ?? '',
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-latex': attrs.latex }),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-latex]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes)],
  renderText: ({ node }) => node.attrs.latex as string,
  markdownTokenName: 'equation',
  markdownTokenizer: {
    name: 'equation',
    level: 'block',
    start: src => src.search(/^\$\$/m),
    tokenize(src) {
      const match = /^\$\$([^$]+)\$\$[^\S\n]*(?:\n|$)/.exec(src)
      return match ? { type: 'equation', raw: match[0], latex: match[1]!.trim() } : undefined
    },
  },
  parseMarkdown: (token, h) => h.createNode('equation', { latex: token.latex ?? '' }),
  renderMarkdown: node => `$$\n${node.attrs?.latex ?? ''}\n$$`,
})

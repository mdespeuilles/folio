import { mergeAttributes, Node } from '@tiptap/core'
import { lineStart } from './line-start.ts'

const DELIMITERS = [/^\\\[([\s\S]*)\\\]$/, /^\\\(([\s\S]*)\\\)$/, /^\$\$([\s\S]*)\$\$$/, /^\$([^$]*)\$$/]

/** LaTeX copied from elsewhere often keeps its delimiters (`\[…\]`, `$$…$$`), which KaTeX rejects. */
export function stripMathDelimiters(latex: string): string {
  const source = latex.trim()
  for (const rule of DELIMITERS) {
    const match = rule.exec(source)
    if (match) return match[1]!.trim()
  }
  return source
}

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
    start: lineStart(/(?:\$\$|\\\[)/),
    tokenize(src) {
      const match = /^(?:\$\$([^$]+)\$\$|\\\[([\s\S]+?)\\\])[^\S\n]*(?:\n|$)/.exec(src)
      return match ? { type: 'equation', raw: match[0], latex: (match[1] ?? match[2])!.trim() } : undefined
    },
  },
  parseMarkdown: (token, h) => h.createNode('equation', { latex: token.latex ?? '' }),
  renderMarkdown: node => `$$\n${stripMathDelimiters(node.attrs?.latex ?? '')}\n$$`,
})

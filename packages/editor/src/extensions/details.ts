import { Details as BaseDetails, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { lineStart } from './line-start.ts'

type Token = { type: string, raw?: string, tokens?: Token[] }

/** Toggle block. Markdown form: the HTML `<details>` element, rendered as such by GitHub and most viewers. */
export const Details = BaseDetails.extend({
  markdownTokenName: 'details',
  markdownTokenizer: {
    name: 'details',
    level: 'block',
    start: lineStart(/<details>/),
    tokenize(src, _tokens, lexer) {
      const open = /^<details>\s*<summary>([^\n]*)<\/summary>[^\S\n]*\n?/.exec(src)
      if (!open) return undefined
      // Walk to the matching closing tag: details can be nested.
      const tags = /^<(\/?)details>[^\S\n]*$/gm
      tags.lastIndex = open[0].length
      let depth = 1
      for (let tag = tags.exec(src); tag; tag = tags.exec(src)) {
        depth += tag[1] ? -1 : 1
        if (depth > 0) continue
        const end = tag.index + tag[0].length
        return {
          type: 'details',
          raw: src.slice(0, end) + (src[end] === '\n' ? '\n' : ''),
          summary: lexer.inlineTokens(open[1]!),
          tokens: lexer.blockTokens(src.slice(open[0].length, tag.index).trim()),
        }
      }
      return undefined
    },
  },
  parseMarkdown: (token, h) => {
    const body = h.parseChildren(token.tokens ?? [])
    return h.createNode('details', {}, [
      h.createNode('detailsSummary', {}, h.parseInline((token.summary ?? []) as Token[])),
      h.createNode('detailsContent', {}, body.length ? body : [{ type: 'paragraph' }]),
    ])
  },
  renderMarkdown: (node, h) => {
    const [summary, content] = node.content ?? []
    const head = h.renderChildren(summary?.content ?? []).replace(/\n/g, ' ')
    const body = h.renderChildren(content?.content ?? [], '\n\n')
    return `<details>\n<summary>${head}</summary>\n\n${body}\n\n</details>`
  },
}).configure({ persist: true })

export { DetailsContent, DetailsSummary }

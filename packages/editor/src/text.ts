import type { JSONContent } from '@tiptap/core'

const INLINE_PARENTS = new Set(['paragraph', 'heading', 'codeBlock', 'detailsSummary', 'image'])

/** Plain text of a document, one line per text block: feeds the search index. */
export function jsonToText(doc: JSONContent): string {
  const lines: string[] = []
  const inline = (node: JSONContent): string => {
    if (node.type === 'hardBreak') return '\n'
    return node.text ?? (node.content ?? []).map(inline).join('')
  }
  const walk = (node: JSONContent) => {
    if (node.type === 'equation') lines.push(String(node.attrs?.latex ?? ''))
    else if (node.type && INLINE_PARENTS.has(node.type)) lines.push(inline(node))
    else node.content?.forEach(walk)
  }
  walk(doc)
  return lines.filter(Boolean).join('\n')
}

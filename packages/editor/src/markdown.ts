import type { JSONContent } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'
import { Marked } from 'marked'
import { schemaExtensions } from './schema.ts'

let manager: MarkdownManager | undefined
// A private marked instance: the global one would accumulate tokenizers from other managers.
const getManager = () => manager ??= new MarkdownManager({
  extensions: schemaExtensions(),
  marked: new Marked() as unknown as NonNullable<ConstructorParameters<typeof MarkdownManager>[0]>['marked'],
})

export const jsonToMarkdown = (doc: JSONContent): string => getManager().serialize(doc).trim() + '\n'

/** Images are block nodes: lift them out of the paragraphs Markdown puts them in. */
function liftImages(node: JSONContent): JSONContent {
  if (!node.content) return node
  const content = node.content.flatMap((child): JSONContent[] => {
    if (child.type !== 'paragraph' || !child.content?.some(c => c.type === 'image')) return [liftImages(child)]
    const out: JSONContent[] = []
    let inline: JSONContent[] = []
    const flush = () => {
      if (inline.some(c => c.type !== 'text' || c.text?.trim())) out.push({ ...child, content: inline })
      inline = []
    }
    for (const c of child.content) {
      if (c.type !== 'image') { inline.push(c); continue }
      flush()
      out.push(c)
    }
    flush()
    return out
  })
  return { ...node, content }
}

/** Inline code takes no other mark here, Markdown allows some: the code stays, or the link when there is one (its address would be lost). */
function settleCode(node: JSONContent): JSONContent {
  const marks = node.marks
  if (marks && marks.length > 1 && marks.some(mark => mark.type === 'code')) {
    const link = marks.some(mark => mark.type === 'link')
    return { ...node, marks: marks.filter(mark => (mark.type === 'code') !== link) }
  }
  return node.content ? { ...node, content: node.content.map(settleCode) } : node
}

export function markdownToJson(markdown: string): JSONContent {
  const doc = settleCode(liftImages(getManager().parse(markdown)))
  return doc.content?.length ? doc : { type: 'doc', content: [{ type: 'paragraph' }] }
}

const BLOCK_SYNTAX = [
  /^#{1,6}\s+\S/m, /^\s*[-*+]\s+\S/m, /^\s*\d+[.)]\s+\S/m, /^>\s?\S/m, /^```/m, /^\$\$/m, /^\\\[[\s\S]+?\\\]\s*$/m, /^(?:-{3,}|\*{3,})\s*$/m, /^\|.+\|\s*$/m, /^!\[[^\]]*\]\(\S+\)/m,
]
const INLINE_SYNTAX = [/\*\*\S[^*\n]*\*\*/, /\[[^\]\n]+\]\([^)\s]+\)/, /`[^`\n]+`/, /==\S[^=\n]*==/, /~~\S[^~\n]*~~/]

export const looksLikeMarkdown = (text: string): boolean =>
  BLOCK_SYNTAX.some(rule => rule.test(text)) || INLINE_SYNTAX.some(rule => rule.test(text))

import type { JSONContent } from '@tiptap/core'

const INLINE_PARENTS = new Set(['paragraph', 'heading', 'codeBlock', 'detailsSummary', 'image'])
/** Blocks without text: what the search index keeps of them. */
const ATOM_TEXT: Record<string, string[]> = {
  equation: ['latex'], file: ['name'], bookmark: ['title', 'description', 'url'], embed: ['name', 'url'], pageLink: ['label'], database: ['label'],
}

/** Plain text of a document, one line per text block: feeds the search index. */
export function jsonToText(doc: JSONContent): string {
  const lines: string[] = []
  const inline = (node: JSONContent): string => {
    if (node.type === 'hardBreak') return '\n'
    if (node.type === 'mention') return `${node.attrs?.kind === 'user' ? '@' : ''}${node.attrs?.label ?? ''}`
    return node.text ?? (node.content ?? []).map(inline).join('')
  }
  const walk = (node: JSONContent) => {
    const atom = node.type ? ATOM_TEXT[node.type] : undefined
    if (atom) lines.push(atom.map(key => node.attrs?.[key]).filter(Boolean).join(' '))
    else if (node.type && INLINE_PARENTS.has(node.type)) lines.push(inline(node))
    else node.content?.forEach(walk)
    if (node.type === 'blockquote' && node.attrs?.source) lines.push(String(node.attrs.source))
  }
  walk(doc)
  return lines.filter(Boolean).join('\n')
}

/** Ids of the databases a document shows. */
export function referencedDatabases(doc: JSONContent): string[] {
  const ids = new Set<string>()
  const walk = (node: JSONContent) => {
    if (node.type === 'database' && node.attrs?.databaseId) ids.add(String(node.attrs.databaseId))
    node.content?.forEach(walk)
  }
  walk(doc)
  return [...ids]
}

/** Ids of the stored files a document refers to. */
export function referencedFiles(doc: JSONContent): string[] {
  const ids = new Set<string>()
  const walk = (node: JSONContent) => {
    if (node.attrs?.fileId) ids.add(String(node.attrs.fileId))
    node.content?.forEach(walk)
  }
  walk(doc)
  return [...ids]
}

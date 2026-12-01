import type { JSONContent } from '@tiptap/core'
import { markdownToJson } from './markdown.ts'
import { BLOCK_TYPES, folioSchema } from './schema.ts'

const BLOCKS = new Set(BLOCK_TYPES)
const SAFE_HREF = /^(?:https?:|mailto:|tel:|[/#])/i
const MAX_DEPTH = 60

/** A document that comes from outside: checked against the schema, with fresh block ids and no unsafe link. Throws when invalid. */
export function importedContent(doc: JSONContent): JSONContent {
  const clean = (node: JSONContent, depth: number): JSONContent => {
    if (depth > MAX_DEPTH) throw new Error('document too deep')
    const marks = node.marks?.filter(mark => mark.type !== 'link' || SAFE_HREF.test(String(mark.attrs?.href ?? '')))
    return {
      ...node,
      ...(node.type && BLOCKS.has(node.type) ? { attrs: { ...node.attrs, id: crypto.randomUUID() } } : {}),
      ...(node.marks ? { marks } : {}),
      ...(node.content ? { content: node.content.map(child => clean(child, depth + 1)) } : {}),
    }
  }
  const json = clean(doc, 0)
  folioSchema().nodeFromJSON(json).check()
  return json
}

/** Title and content of a Markdown file. The title is the front matter's, else the first heading when it opens the file, else the file name. */
export function readMarkdownFile(filename: string, text: string): { title: string, content: JSONContent } {
  let source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  let title = ''
  const front = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(source)
  if (front) {
    title = /^title:(.+)$/m.exec(front[1]!)?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2') ?? ''
    if (/^\w[\w -]*:/m.test(front[1]!)) source = source.slice(front[0].length)
  }
  const doc = markdownToJson(source)
  const first = doc.content?.[0]
  const heading = first?.type === 'heading' && first.attrs?.level === 1 ? textOf(first) : ''
  if (heading && (!title || title === heading)) {
    title = heading
    doc.content = doc.content!.slice(1)
  }
  if (!doc.content?.length) doc.content = [{ type: 'paragraph' }]
  return { title: (title || filename.replace(/\.(?:md|markdown|txt)$/i, '')).slice(0, 300), content: doc }
}

const textOf = (node: JSONContent): string => node.text ?? (node.type === 'mention' ? String(node.attrs?.label ?? '') : (node.content ?? []).map(textOf).join(''))

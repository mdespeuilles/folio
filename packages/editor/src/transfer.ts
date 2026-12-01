import type { Node as PMNode } from '@tiptap/pm/model'
import { prosemirrorJSONToYDoc } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { folioSchema } from './schema.ts'
import { YDOC_FIELD } from './ydoc.ts'

/** Adds blocks at the end of another document, before the empty line it may end with. */
export function appendBlocks(target: Y.Doc, blocks: PMNode[]) {
  const source = prosemirrorJSONToYDoc(folioSchema(), { type: 'doc', content: blocks.map(block => block.toJSON()) }, YDOC_FIELD)
  const copies = source.getXmlFragment(YDOC_FIELD).toArray().map(item => item.clone() as Y.XmlElement | Y.XmlText)
  source.destroy()
  const fragment = target.getXmlFragment(YDOC_FIELD)
  const last = fragment.length ? fragment.get(fragment.length - 1) as Y.XmlElement : undefined
  const blank = last?.nodeName === 'paragraph' && last.toArray().every(child => !child.toString())
  target.transact(() => fragment.insert(fragment.length - (blank ? 1 : 0), copies))
}

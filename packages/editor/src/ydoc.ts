import type { JSONContent } from '@tiptap/core'
import { prosemirrorJSONToYDoc, yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { emptyDocument, folioSchema } from './schema.ts'
import { jsonToText } from './text.ts'

/** Name of the Yjs fragment that holds the ProseMirror document. */
export const YDOC_FIELD = 'default'

export interface DerivedContent { ydoc: Uint8Array, contentJson: Record<string, unknown>, contentText: string }

/** Postgres text and jsonb both reject NUL characters. */
const stripNul = <T>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll('\\u0000', '')) as T

export function deriveContent(doc: Y.Doc): DerivedContent {
  const json = stripNul(yDocToProsemirrorJSON(doc, YDOC_FIELD) as JSONContent)
  return { ydoc: Y.encodeStateAsUpdate(doc), contentJson: json as Record<string, unknown>, contentText: jsonToText(json) }
}

export const contentFromJson = (json: JSONContent = emptyDocument()): DerivedContent =>
  deriveContent(prosemirrorJSONToYDoc(folioSchema(), json, YDOC_FIELD))

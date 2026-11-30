import type { AnyExtension, JSONContent } from '@tiptap/core'
import { getSchema } from '@tiptap/core'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { UniqueID } from '@tiptap/extension-unique-id'
import type { Schema } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { BlockColor, Highlight, TextColor } from './extensions/colors.ts'
import { Callout } from './extensions/callout.ts'
import { CodeBlock } from './extensions/code.ts'
import { Details, DetailsContent, DetailsSummary } from './extensions/details.ts'
import { Equation } from './extensions/equation.ts'
import { ImageBlock } from './extensions/image.ts'

/** Every block node carries a stable unique id. */
export const BLOCK_TYPES = [
  'paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'details', 'detailsSummary', 'detailsContent',
  'callout', 'codeBlock', 'equation', 'horizontalRule', 'image',
]

/** The shared schema, without any view: used by web, collab and the MCP server. `override` swaps in versions with a Vue view. */
export function schemaExtensions(override: Record<string, AnyExtension> = {}): AnyExtension[] {
  const extensions: AnyExtension[] = [
    StarterKit.configure({
      undoRedo: false, // Yjs owns the history
      codeBlock: false,
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: ['mailto', 'tel'], HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
      dropcursor: { color: '#00B5FF', width: 3, class: 'folio-dropcursor' },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    CodeBlock,
    Details,
    DetailsSummary,
    DetailsContent,
    Callout,
    Equation,
    ImageBlock,
    TextColor,
    Highlight,
    BlockColor,
    UniqueID.configure({
      types: BLOCK_TYPES,
      attributeName: 'id',
      generateID: () => crypto.randomUUID(),
      // Only the author of a change creates ids; otherwise every open tab would write its own.
      filterTransaction: tr => !tr.getMeta('y-sync$'),
    }),
  ]
  return extensions.map(extension => override[extension.name] ?? extension)
}

let schema: Schema | undefined
export const folioSchema = (): Schema => schema ??= getSchema(schemaExtensions())

export const emptyDocument = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph', attrs: { id: crypto.randomUUID() } }] })

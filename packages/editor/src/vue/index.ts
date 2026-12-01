import { VueNodeViewRenderer } from '@tiptap/vue-3'
import { Blockquote } from '../extensions/blockquote.ts'
import { Callout } from '../extensions/callout.ts'
import { CodeBlock } from '../extensions/code.ts'
import { Columns } from '../extensions/columns.ts'
import { Equation } from '../extensions/equation.ts'
import { ImageBlock } from '../extensions/image.ts'
import { Bookmark, Embed, FileBlock } from '../extensions/media.ts'
import { DatabaseBlock, Mention, PageLink, TableOfContents } from '../extensions/pages.ts'
import BookmarkView from './BookmarkView.vue'
import CalloutView from './CalloutView.vue'
import CodeBlockView from './CodeBlockView.vue'
import DatabaseBlockView from './DatabaseBlockView.vue'
import EmbedView from './EmbedView.vue'
import EquationView from './EquationView.vue'
import FileView from './FileView.vue'
import ImageView from './ImageView.vue'
import { quoteView } from './quote-view.ts'
import MentionView from './MentionView.vue'
import PageLinkView from './PageLinkView.vue'
import TocView from './TocView.vue'

export { type ContextDatabase, type ContextPage, createUploads, EDITOR_CONTEXT, type EditorContext, useEditorContext } from './context.ts'
export { SmartPaste } from '../extensions/paste.ts'

/** Same schema as the server, with Vue views: pass to `schemaExtensions(vueNodeViews(…))`. */
export const vueNodeViews = (labels: { resizeColumns: string, quoteSource: string, quotePlaceholder: string }) => ({
  blockquote: Blockquote.extend({ addNodeView: () => quoteView({ source: labels.quoteSource, placeholder: labels.quotePlaceholder }) }),
  callout: Callout.extend({ addNodeView: () => VueNodeViewRenderer(CalloutView) }),
  codeBlock: CodeBlock.extend({ addNodeView: () => VueNodeViewRenderer(CodeBlockView) }),
  equation: Equation.extend({ addNodeView: () => VueNodeViewRenderer(EquationView) }),
  image: ImageBlock.extend({ addNodeView: () => VueNodeViewRenderer(ImageView) }),
  file: FileBlock.extend({ addNodeView: () => VueNodeViewRenderer(FileView) }),
  bookmark: Bookmark.extend({ addNodeView: () => VueNodeViewRenderer(BookmarkView) }),
  embed: Embed.extend({ addNodeView: () => VueNodeViewRenderer(EmbedView) }),
  pageLink: PageLink.extend({ addNodeView: () => VueNodeViewRenderer(PageLinkView) }),
  // Everything typed or clicked in a database is its own business; only block drags go through.
  database: DatabaseBlock.extend({ addNodeView: () => VueNodeViewRenderer(DatabaseBlockView, { stopEvent: ({ event }) => !event.type.startsWith('drag') && event.type !== 'drop', ignoreMutation: ({ mutation }) => mutation.type !== 'selection' }) }),
  tableOfContents: TableOfContents.extend({ addNodeView: () => VueNodeViewRenderer(TocView) }),
  mention: Mention.extend({ addNodeView: () => VueNodeViewRenderer(MentionView) }),
  columns: Columns.configure({ resizeLabel: labels.resizeColumns }),
})

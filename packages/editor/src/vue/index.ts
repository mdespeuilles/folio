import { VueNodeViewRenderer } from '@tiptap/vue-3'
import { Callout } from '../extensions/callout.ts'
import { CodeBlock } from '../extensions/code.ts'
import { Equation } from '../extensions/equation.ts'
import { ImageBlock } from '../extensions/image.ts'
import CalloutView from './CalloutView.vue'
import CodeBlockView from './CodeBlockView.vue'
import EquationView from './EquationView.vue'
import ImageView from './ImageView.vue'

export { createUploads, EDITOR_CONTEXT, type EditorContext, useEditorContext } from './context.ts'
export { SmartPaste } from '../extensions/paste.ts'

/** Same schema as the server, with Vue views: pass to `schemaExtensions(vueNodeViews())`. */
export const vueNodeViews = () => ({
  callout: Callout.extend({ addNodeView: () => VueNodeViewRenderer(CalloutView) }),
  codeBlock: CodeBlock.extend({ addNodeView: () => VueNodeViewRenderer(CodeBlockView) }),
  equation: Equation.extend({ addNodeView: () => VueNodeViewRenderer(EquationView) }),
  image: ImageBlock.extend({ addNodeView: () => VueNodeViewRenderer(ImageView) }),
})

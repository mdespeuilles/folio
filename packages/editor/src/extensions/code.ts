import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'

export const lowlight = createLowlight(common)
export const CODE_LANGUAGES = lowlight.listLanguages().sort()

export const CodeBlock = CodeBlockLowlight.extend({
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // Ctrl+A first selects the code, not the whole page.
      'Mod-a': ({ editor }) => {
        const { $from, from, to } = editor.state.selection
        if ($from.parent.type.name !== this.name) return false
        if (from === $from.start() && to === $from.end()) return false
        return editor.commands.setTextSelection({ from: $from.start(), to: $from.end() })
      },
    }
  },
}).configure({ lowlight, defaultLanguage: null, enableTabIndentation: true, tabSize: 2 })

import type { BlockEntry, BlockHost } from '@folio/editor'
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { Suggestion } from '@tiptap/suggestion'
import { isInTable, renderSuggestion, type SuggestionMenuState } from './suggestion'

export interface SlashMenuState extends SuggestionMenuState<BlockEntry> { filter: (query: string) => BlockEntry[] }

export const SlashMenu = Extension.create<{ state: SlashMenuState, host: BlockHost }>({
  name: 'slashMenu',
  addOptions: () => ({ state: null as unknown as SlashMenuState, host: null as unknown as BlockHost }),
  addProseMirrorPlugins() {
    const { state, host } = this.options
    return [Suggestion<BlockEntry>({
      pluginKey: new PluginKey('slashMenu'),
      editor: this.editor,
      char: '/',
      allowedPrefixes: [' '],
      // Cells of a simple table only hold text.
      allow: ({ state: editorState, range }) => {
        const { parent } = editorState.doc.resolve(range.from)
        return (parent.type.name === 'paragraph' || parent.type.name === 'heading') && !isInTable(editorState, range.from)
      },
      items: ({ query }) => state.filter(query),
      command: ({ editor, range, props }) => props.insert(editor, range, host),
      render: renderSuggestion(state),
    })]
  },
})

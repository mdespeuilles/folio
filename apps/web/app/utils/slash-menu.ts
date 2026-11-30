import type { BlockEntry } from '@folio/editor'
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { Suggestion } from '@tiptap/suggestion'

export interface SlashMenuState {
  open: boolean
  items: BlockEntry[]
  index: number
  rect: DOMRect | null
  choose: ((entry: BlockEntry) => void) | null
  filter: (query: string) => BlockEntry[]
}

/** Bridges the suggestion plugin to a reactive state drawn by SlashMenu.vue. */
export const SlashMenu = Extension.create<{ state: SlashMenuState }>({
  name: 'slashMenu',
  addOptions: () => ({ state: null as unknown as SlashMenuState }),
  addProseMirrorPlugins() {
    const { state } = this.options
    return [Suggestion<BlockEntry>({
      pluginKey: new PluginKey('slashMenu'),
      editor: this.editor,
      char: '/',
      allowedPrefixes: [' '],
      allow: ({ state: editorState, range }) => {
        const { parent } = editorState.doc.resolve(range.from)
        return parent.type.name === 'paragraph' || parent.type.name === 'heading'
      },
      items: ({ query }) => state.filter(query),
      command: ({ editor, range, props }) => props.insert(editor, range),
      render: () => {
        const sync = (props: { items: BlockEntry[], command: (entry: BlockEntry) => void, clientRect?: (() => DOMRect | null) | null }) => {
          state.items = props.items
          state.index = Math.min(state.index, Math.max(props.items.length - 1, 0))
          state.rect = props.clientRect?.() ?? state.rect
          state.choose = props.command
          state.open = props.items.length > 0
        }
        return {
          onStart: (props) => { state.index = 0; sync(props) },
          onUpdate: (props) => { state.index = 0; sync(props) },
          onExit: () => { state.open = false; state.choose = null },
          onKeyDown: ({ event }) => {
            if (!state.open) return false
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
            if (step) {
              state.index = (state.index + step + state.items.length) % state.items.length
              return true
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              const entry = state.items[state.index]
              if (entry) state.choose?.(entry)
              return true
            }
            if (event.key === 'Escape') { state.open = false; return true }
            return false
          },
        }
      },
    })]
  },
})

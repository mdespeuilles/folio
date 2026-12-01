import type { SuggestionOptions } from '@tiptap/suggestion'
import type { EditorState } from '@tiptap/pm/state'

/** State of a menu opened while typing, drawn by a Vue component. */
export interface SuggestionMenuState<T> {
  open: boolean
  items: T[]
  index: number
  rect: DOMRect | null
  choose: ((item: T) => void) | null
}

/** Bridges the suggestion plugin to a reactive state. */
export function renderSuggestion<T>(state: SuggestionMenuState<T>): NonNullable<SuggestionOptions<T>['render']> {
  return () => {
    const sync = (props: { items: T[], command: (item: T) => void, clientRect?: (() => DOMRect | null) | null }) => {
      state.items = props.items
      state.index = 0
      state.rect = props.clientRect?.() ?? state.rect
      state.choose = props.command
      state.open = props.items.length > 0
    }
    return {
      onStart: sync,
      onUpdate: sync,
      onExit: () => { state.open = false; state.choose = null },
      onKeyDown: ({ event }) => {
        if (!state.open) return false
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (step) {
          state.index = (state.index + step + state.items.length) % state.items.length
          return true
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const item = state.items[state.index]
          if (item) state.choose?.(item)
          return true
        }
        if (event.key === 'Escape') { state.open = false; return true }
        return false
      },
    }
  }
}

export const isInTable = (state: EditorState, pos: number) => {
  const $pos = state.doc.resolve(pos)
  for (let depth = $pos.depth; depth > 0; depth--) if ($pos.node(depth).type.name === 'table') return true
  return false
}

/** Screen position of a menu next to the text being typed. */
export function menuStyle(rect: DOMRect | null, height: number, width: number) {
  if (!rect) return {}
  const below = window.innerHeight - rect.bottom > height || rect.top < height
  return {
    left: `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 16))}px`,
    ...(below ? { top: `${rect.bottom + 6}px` } : { bottom: `${window.innerHeight - rect.top + 6}px` }),
    maxHeight: `${Math.min(height, below ? window.innerHeight - rect.bottom - 14 : rect.top - 14)}px`,
  }
}

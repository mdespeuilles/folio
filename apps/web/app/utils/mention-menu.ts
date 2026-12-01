import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { Suggestion } from '@tiptap/suggestion'
import type { MentionKind } from '@folio/editor'
import { renderSuggestion, type SuggestionMenuState } from './suggestion'

export interface MentionItem { kind: MentionKind, target: string, label: string, hint?: string, icon?: string, color?: string }
export interface MentionMenuState extends SuggestionMenuState<MentionItem> { filter: (query: string) => MentionItem[] }

export const MentionMenu = Extension.create<{ state: MentionMenuState }>({
  name: 'mentionMenu',
  addOptions: () => ({ state: null as unknown as MentionMenuState }),
  addProseMirrorPlugins() {
    const { state } = this.options
    return [Suggestion<MentionItem>({
      pluginKey: new PluginKey('mentionMenu'),
      editor: this.editor,
      char: '@',
      allowSpaces: true,
      allowedPrefixes: [' ', '(', '\u00A0', '\''],
      allow: ({ state: editorState, range }) => {
        const $pos = editorState.doc.resolve(range.from)
        return !$pos.parent.type.spec.code && !$pos.marks().some(mark => mark.type.name === 'code')
      },
      items: ({ query }) => state.filter(query),
      command: ({ editor, range, props: { kind, target, label } }) => {
        editor.chain().focus().insertContentAt(range, [{ type: 'mention', attrs: { kind, target, label: kind === 'date' ? target : label } }, { type: 'text', text: ' ' }]).run()
      },
      render: renderSuggestion(state),
    })]
  },
})

/** "12/12", "12/12/2026", "2026-12-12"; English writes the month first. */
export function parseDateQuery(query: string, locale: string, today = new Date()): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(query)
  const local = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?$/.exec(query)
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : local
      ? [local[3] ? Number(local[3]) + (local[3].length === 2 ? 2000 : 0) : today.getFullYear(), Number(local[locale === 'en' ? 1 : 2]), Number(local[locale === 'en' ? 2 : 1])]
      : [0, 0, 0]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (!year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

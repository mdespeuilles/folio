<script setup lang="ts">
import { filterBlocks } from '@folio/editor'
import { EDITOR_CONTEXT } from '@folio/editor/vue'
import { Selection } from '@tiptap/pm/state'
import { EditorContent } from '@tiptap/vue-3'
import type * as Y from 'yjs'
import type { SlashMenuState } from '~/utils/slash-menu'

const props = defineProps<{ team: string, pageId: string, doc: Y.Doc, editable: boolean }>()
const emit = defineEmits<{ escapeTop: [] }>()
const { t } = useI18n()
const route = useRoute()

const slash = reactive<SlashMenuState>({
  open: false, items: [], index: 0, rect: null, choose: null,
  filter: (query) => {
    const found = filterBlocks(query, id => ({
      label: t(`editor.blocks.${id}.label`), hint: t(`editor.blocks.${id}.hint`), shortcut: t(`editor.blocks.${id}.shortcut`), keywords: t(`editor.blocks.${id}.keywords`),
    }))
    // The menu is drawn by group: keep keyboard order identical.
    const groups = [...new Set(found.map(entry => entry.group))]
    return groups.flatMap(group => found.filter(entry => entry.group === group))
  },
}) as SlashMenuState

const { editor, context } = usePageEditor({ ...props, slash, onEscapeTop: () => emit('escapeTop') })
provide(EDITOR_CONTEXT, context)
watch(() => props.editable, value => editor.setEditable(value))

function scrollToBlock() {
  const id = route.hash.slice(1)
  if (!/^[0-9a-f-]{36}$/.test(id)) return
  const element = editor.view.dom.querySelector<HTMLElement>(`[data-id="${id}"]`)
  if (!element) return
  element.scrollIntoView({ block: 'center' })
  element.setAttribute('data-block-flash', '')
  setTimeout(() => element.removeAttribute('data-block-flash'), 1800)
}
onMounted(() => setTimeout(scrollToBlock, 100))
watch(() => route.hash, scrollToBlock)
onBeforeUnmount(() => editor.destroy())

defineExpose({
  editor,
  /** Enter in the title: new first line, carrying the text after the cursor. */
  focusStart: (text?: string) => {
    const first = editor.state.doc.firstChild
    const blank = first?.type.name === 'paragraph' && first.content.size === 0
    if (text || (text === '' && !blank)) editor.commands.insertContentAt(0, { type: 'paragraph', ...(text && { content: [{ type: 'text', text }] }) })
    // `commands.focus` waits for the next frame: keys typed meanwhile would be lost.
    editor.view.focus()
    editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)).scrollIntoView())
  },
})
</script>

<template>
  <div>
    <EditorContent :editor="editor" />
    <template v-if="editable">
      <EditorBlockHandle :editor="editor" />
      <EditorFormatBar :editor="editor" />
      <EditorSelectionBar :editor="editor" />
      <EditorSlashMenu :state="slash" @hover="index => slash.index = index" />
    </template>
  </div>
</template>

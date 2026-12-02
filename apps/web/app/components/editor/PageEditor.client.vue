<script setup lang="ts">
import { type BlockRange, filterBlocks, localIsoDate, revealBlock, selectedBlocks } from '@folio/editor'
import { EDITOR_CONTEXT } from '@folio/editor/vue'
import { Selection } from '@tiptap/pm/state'
import { EditorContent } from '@tiptap/vue-3'
import type * as Y from 'yjs'
import { type MentionItem, type MentionMenuState, parseDateQuery } from '~/utils/mention-menu'
import type { SlashMenuState } from '~/utils/slash-menu'

const props = defineProps<{ team: string, pageId: string, doc: Y.Doc, editable: boolean }>()
const emit = defineEmits<{ escapeTop: [] }>()
const { t, locale } = useI18n()
const route = useRoute()

const aiEnabled = useAiEnabled()
const slash = reactive<SlashMenuState>({
  open: false, items: [], index: 0, rect: null, choose: null,
  filter: (query) => {
    const found = filterBlocks(query, id => ({
      label: t(`editor.blocks.${id}.label`), hint: t(`editor.blocks.${id}.hint`), shortcut: t(`editor.blocks.${id}.shortcut`), keywords: t(`editor.blocks.${id}.keywords`),
    }))
    // The menu is drawn by group: keep keyboard order identical.
    const offered = aiEnabled.value ? found : found.filter(entry => entry.group !== 'ai')
    const groups = [...new Set(offered.map(entry => entry.group))]
    return groups.flatMap(group => offered.filter(entry => entry.group === group))
  },
}) as SlashMenuState

const { list } = usePages()
const { members, load: loadMembers } = useMembers()
onMounted(() => { loadMembers().catch(() => {}) })

const formatDate = (iso: string) => new Intl.DateTimeFormat(locale.value, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
const mentions = reactive<MentionMenuState>({
  open: false, items: [], index: 0, rect: null, choose: null,
  filter: (query) => {
    const q = normalizeText(query.trim())
    const matches = (text: string) => normalizeText(text).includes(q)
    const people = members.value.filter(member => matches(member.name)).slice(0, 5).map((member): MentionItem => ({ kind: 'user', target: member.id, label: member.name }))
    const typed = parseDateQuery(query.trim(), locale.value)
    const days = ([['today', 0], ['tomorrow', 1], ['yesterday', -1]] as const).filter(([name]) => matches(t(`editor.mention.${name}`)))
      .map(([name, offset]): MentionItem => ({ kind: 'date', target: localIsoDate(offset), label: t(`editor.mention.${name}`), hint: formatDate(localIsoDate(offset)) }))
    const dates = typed ? [{ kind: 'date', target: typed, label: formatDate(typed) } satisfies MentionItem] : days
    const pages = list.value.filter(page => page.id !== props.pageId && matches(page.title || t('page.untitled'))).slice(0, 5)
      .map((page): MentionItem => ({ kind: 'page', target: page.id, label: page.title || t('page.untitled'), icon: page.icon, color: page.color }))
    return [...people, ...dates, ...pages]
  },
}) as MentionMenuState

const moving = ref<BlockRange[] | null>(null)
const { editor, context, importPastedImages } = usePageEditor({
  ...props, slash, mentions, onEscapeTop: () => emit('escapeTop'), onMoveBlocks: () => { moving.value = selectedBlocks(editor) },
  askAi: () => {
    if (!aiEnabled.value) return false
    ai.openWrite()
    return true
  },
})
const ai = useAiWriter(editor, { team: props.team, pageId: props.pageId })
provide(EDITOR_CONTEXT, context)

const imported = useImportedPages()
onMounted(() => {
  if (!imported.value.includes(props.pageId) || !props.editable) return
  imported.value = imported.value.filter(id => id !== props.pageId)
  importPastedImages()
})
watch(() => props.editable, value => editor.setEditable(value))

function scrollToBlock() {
  const id = route.hash.slice(1)
  if (!/^[0-9a-f-]{36}$/.test(id)) return
  revealBlock(editor, id)
  const element = editor.view.dom.querySelector<HTMLElement>(`[data-id="${id}"]`)
  if (!element) return
  element.scrollIntoView({ block: 'center' })
  element.setAttribute('data-block-flash', '')
  setTimeout(() => element.removeAttribute('data-block-flash'), 1800)
}
onMounted(() => setTimeout(scrollToBlock, 100))
watch(() => route.hash, scrollToBlock)
const active = useActiveEditor()
onMounted(() => { active.value = { editor, pageId: props.pageId } })
onBeforeUnmount(() => {
  if (active.value?.editor === editor) active.value = null
  editor.destroy()
})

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
  <div class="relative">
    <EditorContent :editor="editor" />
    <template v-if="editable">
      <EditorBlockHandle :editor="editor" @move="ranges => moving = ranges" />
      <EditorFormatBar :editor="editor" :ai="aiEnabled" @ask-ai="ai.openSelection()" />
      <EditorAiPanel :editor="editor" :ai="ai" :team="team" />
      <EditorSelectionBar :editor="editor" @move="ranges => moving = ranges" />
      <EditorMoveBlocksModal v-model="moving" :editor="editor" :page-id="pageId" />
      <EditorTableMenu :editor="editor" />
      <EditorMentionMenu :state="mentions" @hover="index => mentions.index = index" />
      <EditorSlashMenu :state="slash" @hover="index => slash.index = index" />
    </template>
  </div>
</template>

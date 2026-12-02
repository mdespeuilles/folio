<script setup lang="ts">
import { canTurnInto, type ColorToken, selectedBlocks, TURN_INTO, turnInto, type TurnIntoTarget } from '@folio/editor'
import { isNodeRangeSelection } from '@tiptap/extension-node-range'
import { NodeSelection } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/vue-3'
import { BubbleMenu } from '@tiptap/vue-3/menus'

const props = defineProps<{ editor: Editor, ai?: boolean }>()
const emit = defineEmits<{ askAi: [] }>()
const { t } = useI18n()
const linkOpen = ref(false)
const colorOpen = ref(false)
const href = ref('')

const marks = [
  { name: 'bold', icon: 'i-lucide-bold', run: () => props.editor.chain().focus().toggleBold().run() },
  { name: 'italic', icon: 'i-lucide-italic', run: () => props.editor.chain().focus().toggleItalic().run() },
  { name: 'underline', icon: 'i-lucide-underline', run: () => props.editor.chain().focus().toggleUnderline().run() },
  { name: 'strike', icon: 'i-lucide-strikethrough', run: () => props.editor.chain().focus().toggleStrike().run() },
  { name: 'code', icon: 'i-lucide-code', run: () => props.editor.chain().focus().toggleCode().run() },
]

const shouldShow = ({ editor, from, to }: { editor: { isEditable: boolean, isActive: (name: string) => boolean, state: Editor['state'] }, from: number, to: number }) => {
  const { selection } = editor.state
  if (!editor.isEditable || isNodeRangeSelection(selection) || selection instanceof NodeSelection || editor.isActive('codeBlock')) return false
  return from !== to && editor.state.doc.textBetween(from, to, ' ').trim().length > 0
}

const currentBlock = computed<TurnIntoTarget>(() => {
  const { editor } = props
  for (const level of [1, 2, 3] as const) if (editor.isActive('heading', { level })) return `heading${level}`
  return (['taskList', 'bulletList', 'orderedList', 'callout', 'blockquote', 'details'] as const).find(name => editor.isActive(name)) ?? 'paragraph'
})
const turnItems = computed(() => TURN_INTO.map(target => ({
  label: t(`editor.blocks.${target}.label`), icon: `i-lucide-${TURN_INTO_ICONS[target]}`,
  onSelect: () => turnInto(props.editor, selectedBlocks(props.editor), target),
})))

function openLink() {
  href.value = (props.editor.getAttributes('link').href as string | undefined) ?? ''
  linkOpen.value = true
}
function applyLink() {
  const value = href.value.trim()
  linkOpen.value = false
  const chain = props.editor.chain().focus().extendMarkRange('link')
  if (!value) { chain.unsetLink().run(); return }
  // setLink refuses unsafe protocols (javascript:, data:…).
  chain.setLink({ href: /^[a-z][a-z0-9+.-]*:|^[/#]/i.test(value) ? value : `https://${value}` }).run()
}
const textColor = computed(() => props.editor.getAttributes('textColor').color as ColorToken | undefined)
const highlight = computed(() => props.editor.getAttributes('highlight').color as ColorToken | undefined)

const onShortcut = (event: KeyboardEvent) => {
  if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || !props.editor.isFocused || props.editor.state.selection.empty) return
  event.preventDefault()
  openLink()
}
onMounted(() => document.addEventListener('keydown', onShortcut))
onBeforeUnmount(() => document.removeEventListener('keydown', onShortcut))
</script>

<template>
  <BubbleMenu :editor="editor" :should-show="shouldShow" :options="{ placement: 'top', offset: 8 }" class="z-40">
    <div role="toolbar" :aria-label="t('editor.format.label')" class="flex items-center gap-0.5 rounded-[10px] border border-default bg-default p-1 shadow-[0_10px_28px_rgba(20,20,40,0.14)]">
      <template v-if="ai">
        <button type="button" class="format-button gap-1.5 text-[13.5px] font-semibold text-ai-700" @mousedown.prevent @click="emit('askAi')">
          <UIcon name="i-lucide-sparkles" class="size-3.5 text-ai-500" />{{ t('ai.ask') }}
        </button>
        <span aria-hidden="true" class="mx-1 h-[18px] w-px bg-accented" />
      </template>
      <UDropdownMenu v-if="canTurnInto(editor, selectedBlocks(editor))" :items="turnItems" :modal="false">
        <button type="button" class="format-button gap-1 text-[13.5px]" :aria-label="t('editor.block.turnInto')" @mousedown.prevent>
          {{ t(`editor.blocks.${currentBlock}.label`) }}<UIcon name="i-lucide-chevron-down" class="size-3 text-muted" />
        </button>
      </UDropdownMenu>
      <span aria-hidden="true" class="mx-1 h-[18px] w-px bg-accented" />
      <button
        v-for="mark in marks" :key="mark.name" type="button" class="format-button" :aria-label="t(`editor.format.${mark.name}`)" :title="t(`editor.format.${mark.name}`)"
        :aria-pressed="editor.isActive(mark.name)" @mousedown.prevent @click="mark.run"
      >
        <UIcon :name="mark.icon" class="size-4" />
      </button>
      <UPopover v-model:open="linkOpen" :portal="false">
        <button type="button" class="format-button" :aria-label="t('editor.format.link')" :title="t('editor.format.link')" :aria-pressed="editor.isActive('link')" @mousedown.prevent @click="openLink">
          <UIcon name="i-lucide-link" class="size-4" />
        </button>
        <template #content>
          <form class="flex gap-2 p-2" @submit.prevent="applyLink">
            <UInput v-model="href" autofocus class="w-64" placeholder="https://" :aria-label="t('editor.format.linkAddress')" />
            <UButton type="submit">
              {{ t('common.apply') }}
            </UButton>
          </form>
        </template>
      </UPopover>
      <UPopover v-model:open="colorOpen" :portal="false">
        <button type="button" class="format-button" :aria-label="t('editor.format.color')" :title="t('editor.format.color')" @mousedown.prevent>
          <UIcon name="i-lucide-baseline" class="size-4" :style="{ color: textColor ? `var(--text-${textColor})` : undefined }" />
        </button>
        <template #content>
          <EditorColorGrid
            :text="textColor" :background="highlight"
            @text="color => editor.commands.setTextColor(color)" @background="color => editor.commands.setHighlightColor(color)"
          />
        </template>
      </UPopover>
    </div>
  </BubbleMenu>
</template>

<style scoped>
.format-button { display: flex; align-items: center; justify-content: center; height: 30px; min-width: 30px; padding: 0 7px; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.format-button:hover { background: var(--ui-bg-elevated); }
.format-button[aria-pressed="true"] { background: #E3F6FF; color: #0078C0; }
</style>

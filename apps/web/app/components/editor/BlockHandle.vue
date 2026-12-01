<script setup lang="ts">
import { canTurnInto, colorBlocks, type ColorToken, deleteBlocks, duplicateBlocks, selectedBlocks, TURN_INTO, turnInto } from '@folio/editor'
import { DragHandle } from '@tiptap/extension-drag-handle-vue-3'
import { isNodeRangeSelection } from '@tiptap/extension-node-range'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/vue-3'
import type { DropdownMenuItem } from '@nuxt/ui'

const props = defineProps<{ editor: Editor }>()
const { t } = useI18n()
const toast = useToast()
const node = shallowRef<PMNode | null>(null)
const pos = ref(-1)
const open = ref(false)

// Drag handles go on top-level blocks and, inside lists and containers, on each item.
const nested = {
  edgeDetection: 'none' as const,
  rules: [{
    id: 'toggleParts',
    // A toggle moves as a whole: neither its title nor its content wrapper can leave it.
    evaluate: ({ node: candidate }: { node: PMNode }) => (['detailsSummary', 'detailsContent'].includes(candidate.type.name) ? 1000 : 0),
  }, {
    id: 'calloutFirstLine',
    // The first line of a callout stands for the callout itself: moving or coloring it acts on the whole box.
    evaluate: ({ node: candidate, parent, isFirst }: { node: PMNode, parent: PMNode | null, isFirst: boolean }) =>
      (isFirst && candidate.isTextblock && parent?.type.name === 'callout' ? 1000 : 0),
  }],
}

function onNodeChange(data: { node: PMNode | null, pos: number }) {
  if (open.value) return
  node.value = data.node
  pos.value = data.pos
}
const lock = (locked: boolean) => props.editor.view.dispatch(props.editor.state.tr.setMeta('lockDragHandle', locked).setMeta('addToHistory', false))
watch(open, lock)

/** The menu acts on the whole selection when the handle belongs to it, on the hovered block otherwise. */
function ranges() {
  if (!node.value || pos.value < 0) return []
  const own = { from: pos.value, to: pos.value + node.value.nodeSize }
  if (isNodeRangeSelection(props.editor.state.selection)) {
    const selected = selectedBlocks(props.editor)
    if (selected.some(range => range.from <= own.from && range.to >= own.to)) return selected
  }
  return [own]
}

function addBelow() {
  if (!node.value) return
  const { editor } = props
  const isItem = ['listItem', 'taskItem'].includes(node.value.type.name)
  const emptyLine = node.value.type.name === 'paragraph' && node.value.content.size === 0
  let at = pos.value
  if (!emptyLine) {
    at += node.value.nodeSize
    editor.commands.insertContentAt(at, isItem ? { type: node.value.type.name, content: [{ type: 'paragraph' }] } : { type: 'paragraph' })
  }
  // Focus at once: the next key must reach the editor, not this button.
  editor.view.focus()
  editor.chain().setTextSelection(at + (isItem ? 2 : 1)).insertContent('/').run()
}

async function copyLink() {
  const id = node.value?.attrs.id as string | undefined
  if (!id) return
  await navigator.clipboard.writeText(`${location.origin}${location.pathname}#${id}`)
  toast.add({ title: t('editor.block.linkCopied'), icon: 'i-lucide-check', color: 'success' })
}

const items = computed<DropdownMenuItem[][]>(() => {
  if (!open.value) return []
  const convertible = canTurnInto(props.editor, ranges())
  const colorable = ranges().some(({ from }) => 'blockColor' in (props.editor.state.doc.nodeAt(from)?.attrs ?? {}))
  return [
    [
      ...(convertible ? [{
        label: t('editor.block.turnInto'), icon: 'i-lucide-repeat-2',
        children: TURN_INTO.map(target => ({ label: t(`editor.blocks.${target}.label`), icon: `i-lucide-${TURN_INTO_ICONS[target]}`, onSelect: () => turnInto(props.editor, ranges(), target) })),
      }] : []),
      ...(colorable ? [{ label: t('editor.block.color'), icon: 'i-lucide-palette', children: [[{ label: t('editor.block.color'), slot: 'colors' as const, onSelect: (event: Event) => event.preventDefault() }]] }] : []),
      { label: t('editor.block.duplicate'), icon: 'i-lucide-copy', kbds: ['meta', 'd'], onSelect: () => duplicateBlocks(props.editor, ranges()) },
      { label: t('editor.block.copyLink'), icon: 'i-lucide-link', onSelect: copyLink },
    ],
    [{ label: t('editor.block.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => deleteBlocks(props.editor, ranges()) }],
  ]
})
const setColor = (kind: 'blockColor' | 'blockBackground', color: ColorToken | null) => {
  colorBlocks(props.editor, ranges(), kind, color)
  open.value = false
}
</script>

<template>
  <DragHandle :editor="editor" :nested="nested" :on-node-change="onNodeChange" :compute-position-config="{ placement: 'left-start', strategy: 'absolute' }" class="folio-handle flex gap-0.5 pr-1.5">
    <UTooltip :text="t('editor.block.addHelp')">
      <button type="button" class="flex h-[26px] w-[22px] cursor-pointer items-center justify-center rounded-[5px] text-muted hover:bg-accented" :aria-label="t('editor.block.add')" @click="addBelow">
        <UIcon name="i-lucide-plus" class="size-3.5" />
      </button>
    </UTooltip>
    <UTooltip :text="t('editor.block.handleHelp')">
      <button
        type="button" class="relative flex h-[26px] w-[18px] cursor-grab items-center justify-center rounded-[5px] text-muted hover:bg-accented" :class="{ 'bg-accented': open }"
        :aria-label="t('editor.block.handle')" aria-haspopup="menu" :aria-expanded="open" data-testid="block-handle" @click="open = true"
      >
        <UIcon name="i-lucide-grip-vertical" class="size-4" />
        <UDropdownMenu v-model:open="open" :items="items" :content="{ align: 'start', side: 'bottom' }" :ui="{ content: 'w-60' }">
          <span aria-hidden="true" tabindex="-1" class="pointer-events-none absolute inset-0" />
          <template #colors>
            <EditorColorGrid
              :text="node?.attrs.blockColor" :background="node?.attrs.blockBackground"
              @text="color => setColor('blockColor', color)" @background="color => setColor('blockBackground', color)"
            />
          </template>
        </UDropdownMenu>
      </button>
    </UTooltip>
  </DragHandle>
</template>

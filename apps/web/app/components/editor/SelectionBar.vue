<script setup lang="ts">
import { type BlockRange, canTurnInto, colorBlocks, deleteBlocks, duplicateBlocks, selectedBlocks, TURN_INTO, turnInto } from '@folio/editor'
import { isNodeRangeSelection } from '@tiptap/extension-node-range'
import type { Editor } from '@tiptap/vue-3'

const props = defineProps<{ editor: Editor }>()
const emit = defineEmits<{ move: [ranges: BlockRange[]] }>()
const { t } = useI18n()
const ranges = computed(() => (isNodeRangeSelection(props.editor.state.selection) ? selectedBlocks(props.editor) : []))
const turnItems = computed(() => TURN_INTO.map(target => ({
  label: t(`editor.blocks.${target}.label`), icon: `i-lucide-${TURN_INTO_ICONS[target]}`, onSelect: () => turnInto(props.editor, ranges.value, target),
})))
</script>

<template>
  <div
    v-if="ranges.length > 1 && editor.isEditable" role="toolbar" :aria-label="t('editor.selection.label')" data-testid="selection-bar"
    class="fixed bottom-8 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-ink-900 py-1.5 pl-3 pr-1.5 text-[13.5px] text-white shadow-[0_12px_30px_rgba(20,20,40,0.25)] md:ml-[124px]"
  >
    <span class="mr-1.5 whitespace-nowrap font-semibold">{{ t('editor.selection.count', { n: ranges.length }, ranges.length) }}</span>
    <UDropdownMenu v-if="canTurnInto(editor, ranges)" :items="turnItems">
      <button type="button" class="cursor-pointer rounded-lg px-2.5 py-1.5 hover:bg-white/10" @mousedown.prevent>
        {{ t('editor.block.turnInto') }}
      </button>
    </UDropdownMenu>
    <UPopover>
      <button type="button" class="cursor-pointer rounded-lg px-2.5 py-1.5 hover:bg-white/10" @mousedown.prevent>
        {{ t('editor.block.color') }}
      </button>
      <template #content>
        <EditorColorGrid @text="color => colorBlocks(editor, ranges, 'blockColor', color)" @background="color => colorBlocks(editor, ranges, 'blockBackground', color)" />
      </template>
    </UPopover>
    <button type="button" class="cursor-pointer rounded-lg px-2.5 py-1.5 hover:bg-white/10" @mousedown.prevent @click="duplicateBlocks(editor, ranges)">
      {{ t('editor.block.duplicate') }}
    </button>
    <button type="button" class="cursor-pointer rounded-lg px-2.5 py-1.5 hover:bg-white/10" @mousedown.prevent @click="emit('move', ranges)">
      {{ t('editor.move.short') }}
    </button>
    <button type="button" class="flex cursor-pointer rounded-lg p-2 text-[#FF8A9A] hover:bg-white/10" :aria-label="t('editor.selection.delete')" @mousedown.prevent @click="deleteBlocks(editor, ranges)">
      <UIcon name="i-lucide-trash-2" class="size-4" />
    </button>
  </div>
</template>

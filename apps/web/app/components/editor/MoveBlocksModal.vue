<script setup lang="ts">
import type { BlockRange } from '@folio/editor'
import type { Editor } from '@tiptap/vue-3'

const props = defineProps<{ editor: Editor, pageId: string }>()
const ranges = defineModel<BlockRange[] | null>({ required: true })
const { t } = useI18n()
const { moveBlocks } = useBlockTransfer()
const open = computed({ get: () => !!ranges.value, set: (value) => { if (!value) ranges.value = null } })
function choose(id: string | null) {
  const moved = ranges.value
  ranges.value = null
  if (id && moved) moveBlocks(props.editor, moved, id)
}
</script>

<template>
  <UModal v-model:open="open" :title="t('editor.move.title')" :description="t('editor.move.help')">
    <template #body>
      <PagePicker :exclude="page => page.id === pageId" @choose="choose" />
    </template>
  </UModal>
</template>

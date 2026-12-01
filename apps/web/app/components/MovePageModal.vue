<script setup lang="ts">
const props = defineProps<{ pageId: string }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const { list, byId, isInside, move } = usePages()
const { show } = useApiError()

async function choose(parentId: string | null) {
  open.value = false
  const count = list.value.filter(page => page.parentId === parentId && page.id !== props.pageId).length
  await move(props.pageId, parentId, count).catch(show)
}
</script>

<template>
  <UModal v-model:open="open" :title="t('page.moveTitle', { title: byId.get(pageId)?.title || t('page.untitled') })" :description="t('page.moveHelp')">
    <template #body>
      <PagePicker root :exclude="page => isInside(page.id, pageId)" @choose="choose" />
    </template>
  </UModal>
</template>

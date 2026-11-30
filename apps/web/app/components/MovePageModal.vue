<script setup lang="ts">
const props = defineProps<{ pageId: string }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const { list, byId, ancestors, isInside, move } = usePages()
const { show } = useApiError()
const search = ref('')

const normalize = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const path = (id: string) => ancestors(id).slice(0, -1).map(page => page.title || t('page.untitled')).join(' › ')
const targets = computed(() => list.value
  .filter(page => !isInside(page.id, props.pageId) && normalize(page.title || t('page.untitled')).includes(normalize(search.value))))

async function choose(parentId: string | null) {
  open.value = false
  const count = list.value.filter(page => page.parentId === parentId && page.id !== props.pageId).length
  await move(props.pageId, parentId, count).catch(show)
}
</script>

<template>
  <UModal v-model:open="open" :title="t('page.moveTitle', { title: byId.get(pageId)?.title || t('page.untitled') })" :description="t('page.moveHelp')">
    <template #body>
      <UInput v-model="search" icon="i-lucide-search" :placeholder="t('page.moveSearch')" :aria-label="t('page.moveSearch')" class="mb-3 w-full" autofocus />
      <ul class="flex max-h-80 flex-col overflow-y-auto">
        <li v-if="!search">
          <button type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-elevated" @click="choose(null)">
            <UIcon name="i-lucide-corner-left-up" class="size-5 text-muted" />{{ t('page.moveRoot') }}
          </button>
        </li>
        <li v-for="page in targets" :key="page.id">
          <button type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-elevated" @click="choose(page.id)">
            <PageTile :icon="page.icon" :color="page.color" />
            <span class="truncate">{{ page.title || t('page.untitled') }}</span>
            <span class="ml-auto truncate text-xs text-muted">{{ path(page.id) }}</span>
          </button>
        </li>
      </ul>
    </template>
  </UModal>
</template>

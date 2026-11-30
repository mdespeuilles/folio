<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })
const { t, d } = useI18n()
const { listTrash, restore, purge, slug } = usePages()
const { show } = useApiError()
const pages = ref<PageItem[]>([])
const confirming = ref<string | null>(null)

const reload = async () => { pages.value = await listTrash().catch((e) => { show(e); return [] }) }
watch(open, (value) => { if (value) { confirming.value = null; reload() } })

async function onRestore(id: string) {
  try {
    await restore(id)
    open.value = false
    await navigateTo(`/t/${slug.value}/p/${id}`)
  }
  catch (e) { show(e) }
}
async function onPurge(id: string) {
  if (confirming.value !== id) { confirming.value = id; return }
  await purge(id).catch(show)
  confirming.value = null
  await reload()
}
</script>

<template>
  <UModal v-model:open="open" :title="t('trash.title')" :description="t('trash.help')">
    <template #body>
      <p v-if="!pages.length" class="py-6 text-center text-muted">
        {{ t('trash.empty') }}
      </p>
      <ul class="flex max-h-96 flex-col overflow-y-auto">
        <li v-for="page in pages" :key="page.id" class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted">
          <PageTile :icon="page.icon" :color="page.color" />
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ page.title || t('page.untitled') }}</span>
            <span class="block text-xs text-muted">{{ t('trash.deletedOn', { date: d(new Date(page.deletedAt!), { dateStyle: 'medium', timeStyle: 'short' }) }) }}</span>
          </span>
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-undo-2" @click="onRestore(page.id)">
            {{ t('trash.restore') }}
          </UButton>
          <UButton size="sm" color="error" :variant="confirming === page.id ? 'solid' : 'ghost'" icon="i-lucide-trash-2" @click="onPurge(page.id)">
            {{ t(confirming === page.id ? 'trash.confirmPurge' : 'trash.purge') }}
          </UButton>
        </li>
      </ul>
    </template>
  </UModal>
</template>

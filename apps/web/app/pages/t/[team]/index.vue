<script setup lang="ts">
const { t } = useI18n()
const { slug, tree, list, create } = usePages()
const { show } = useApiError()
const last = import.meta.client ? localStorage.getItem(`folio:last:${slug.value}`) : null

onMounted(() => {
  const target = list.value.find(page => page.id === last) ?? tree.value[0]
  if (target) navigateTo(`/t/${slug.value}/p/${target.id}`, { replace: true })
})
async function start() {
  try { await navigateTo(`/t/${slug.value}/p/${(await create()).id}`) }
  catch (e) { show(e) }
}
</script>

<template>
  <div v-if="!tree.length" class="m-auto flex flex-col items-center gap-4 p-8 text-center">
    <PageTile icon="book-open" color="sky" size="lg" />
    <h1 class="text-2xl font-bold">
      {{ t('page.emptyTeamTitle') }}
    </h1>
    <p class="text-muted">
      {{ t('page.emptyTeamText') }}
    </p>
    <UButton size="lg" icon="i-lucide-plus" @click="start">
      {{ t('page.new') }}
    </UButton>
  </div>
</template>

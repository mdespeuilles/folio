<script setup lang="ts">
const { t } = useI18n()
const route = useRoute()
const { slug, refresh } = usePages()
const { load: loadFavorites } = useFavorites()
const open = ref(false)
const aiEnabled = useAiEnabled()

await callOnce(`pages:${slug.value}`, () => Promise.all([refresh(), loadFavorites()]), { mode: 'navigation' })
watch(slug, async (next, previous) => {
  if (!next || next === 'undefined' || next === previous) return
  await Promise.all([refresh(), loadFavorites(), $fetch(`/api/t/${next}/activate`, { method: 'POST' })])
})
watch(() => route.fullPath, () => { open.value = false })

// Other tabs may have changed the tree.
const onFocus = () => { refresh().catch(() => {}) }
onMounted(() => {
  window.addEventListener('focus', onFocus)
  $fetch(`/api/t/${slug.value}/activate`, { method: 'POST' }).catch(() => {})
})
onBeforeUnmount(() => window.removeEventListener('focus', onFocus))
</script>

<template>
  <div class="flex h-screen overflow-hidden bg-default">
    <a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-default focus:p-3">{{ t('nav.skip') }}</a>
    <div v-if="open" class="fixed inset-0 z-30 bg-ink-950/30 md:hidden" @click="open = false" />
    <AppSidebar :class="open ? 'max-md:translate-x-0' : 'max-md:-translate-x-full'" class="max-md:fixed max-md:z-40 max-md:transition-transform" />
    <main id="main" class="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
      <UButton class="fixed left-2 top-2 z-[25] md:hidden" icon="i-lucide-menu" color="neutral" variant="outline" :aria-label="t('nav.openMenu')" @click="open = true" />
      <slot />
    </main>
    <AssistantPanel v-if="aiEnabled" />
  </div>
</template>

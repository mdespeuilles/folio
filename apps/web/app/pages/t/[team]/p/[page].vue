<script setup lang="ts">
definePageMeta({ key: route => `${String(route.params.team)}/${String(route.params.page)}` })
const route = useRoute()
const id = String(route.params.page)
const { slug, byId, refresh } = usePages()
const { t } = useI18n()

// Not in the live tree: unknown, trashed, or from another team. The API answers the same 404 to all three.
const trashed = ref<PageItem | null>(null)
if (!byId.value.has(id)) {
  await refresh()
  if (!byId.value.has(id)) {
    trashed.value = await useRequestFetch()<PageItem>(`/api/t/${slug.value}/pages/${id}`).catch(() => null)
    if (!trashed.value) throw createError({ statusCode: 404, fatal: true })
  }
}
const page = computed(() => byId.value.get(id) ?? trashed.value)
useHead({ title: () => page.value?.title || t('page.untitled') })
onMounted(() => localStorage.setItem(`folio:last:${slug.value}`, id))
// Trashed from another tab: fall back to the team home.
watch(page, (value) => { if (!value) navigateTo(`/t/${slug.value}`) })
</script>

<template>
  <PageView v-if="page" :page="page" :readonly="!!trashed && !byId.has(id)" />
</template>

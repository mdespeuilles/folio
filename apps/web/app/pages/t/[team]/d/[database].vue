<script setup lang="ts">
definePageMeta({ key: route => `${String(route.params.team)}/d/${String(route.params.database)}` })
const route = useRoute()
const id = String(route.params.database)
const { t } = useI18n()
const { slug, byId, ancestors } = usePages()

const { data: database, error } = await useFetch<DatabaseItem>(`/api/t/${slug.value}/databases/${id}`)
if (error.value || !database.value) throw createError({ statusCode: 404, fatal: true })
const path = computed(() => (database.value && byId.value.has(database.value.pageId) ? ancestors(database.value.pageId) : []))
useHead({ title: () => database.value?.title || t('database.untitled') })
// A result of the search opens its row.
const openRow = computed(() => (typeof route.query.row === 'string' ? route.query.row : undefined))
const removed = () => { navigateTo(database.value && byId.value.has(database.value.pageId) ? `/t/${slug.value}/p/${database.value.pageId}` : `/t/${slug.value}`) }
</script>

<template>
  <div class="flex min-h-full flex-col">
    <header class="sticky top-0 z-20 flex min-h-12 items-center bg-default/95 px-5 py-2.5 max-md:pl-14">
      <nav :aria-label="t('nav.breadcrumb')" class="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-muted">
        <template v-for="item in path" :key="item.id">
          <NuxtLink :to="`/t/${slug}/p/${item.id}`" class="flex min-w-0 items-center gap-1.5 rounded hover:text-default">
            <PageTile :icon="item.icon" :color="item.color" size="xs" /><span class="truncate">{{ item.title || t('page.untitled') }}</span>
          </NuxtLink>
          <span aria-hidden="true">›</span>
        </template>
        <span class="truncate font-medium text-default" aria-current="page">{{ database?.title || t('database.untitled') }}</span>
      </nav>
    </header>
    <div class="w-full px-5 pb-24 pt-7 sm:px-12">
      <ClientOnly>
        <DatabaseView :database-id="id" :team="slug" :storage-key="id" editable :open-row="openRow" @renamed="title => { if (database) database.title = title }" @removed="removed" />
      </ClientOnly>
    </div>
  </div>
</template>

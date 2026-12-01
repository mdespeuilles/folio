<script setup lang="ts">
import PublicDocument from '@folio/editor/public'

definePageMeta({ layout: false, key: route => route.path })
const route = useRoute()
const { t } = useI18n()
const slug = String(route.params.slug)
const pageId = route.params.page ? String(route.params.page) : undefined

// A refused link must not be indexed either.
const robots = import.meta.server ? useResponseHeader('X-Robots-Tag') : ref<string>()
const cache = import.meta.server ? useResponseHeader('Cache-Control') : ref<string>()
const referrer = import.meta.server ? useResponseHeader('Referrer-Policy') : ref<string>()
robots.value = 'noindex, nofollow'
cache.value = 'private, no-store'
referrer.value = 'strict-origin-when-cross-origin'

const { data, error, refresh } = await useFetch(`/api/p/${encodeURIComponent(slug)}`, { query: { page: pageId }, key: `public:${route.path}` })
if (error.value || !data.value) throw createError({ statusCode: error.value?.statusCode === 404 ? 404 : 500, fatal: true })
if (!data.value.noindex) robots.value = 'all'

const page = computed(() => (data.value?.locked === false ? data.value.page : null))
const title = computed(() => (data.value?.locked ? data.value.title : page.value?.title) || t('page.untitled'))
useHead({ title })
useSeoMeta({ robots: () => (data.value?.noindex === false ? 'index, follow' : 'noindex, nofollow') })

const rootId = computed(() => (data.value?.locked === false ? data.value.rootId : ''))
const pageUrl = (id: string) => (id === rootId.value ? `/p/${slug}` : `/p/${slug}/${id}`)
const fileUrl = (id: string, download?: boolean) => `/api/p/${slug}/files/${id}?page=${page.value?.id}${download ? '&download' : ''}`
</script>

<template>
  <PublicPassword v-if="data?.locked" :slug="slug" :title="data.title" :author="data.author" :noindex="data.noindex" @unlocked="refresh()" />
  <div v-else-if="page" class="flex min-h-screen flex-col bg-default">
    <header v-if="page.ancestors.length" class="px-5 py-2.5">
      <nav :aria-label="t('nav.breadcrumb')" class="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-muted">
        <template v-for="item in page.ancestors" :key="item.id">
          <NuxtLink :to="pageUrl(item.id)" class="flex items-center gap-1.5 rounded hover:text-default">
            <PageTile :icon="item.icon" :color="item.color" size="xs" />{{ item.title || t('page.untitled') }}
          </NuxtLink>
          <span aria-hidden="true">›</span>
        </template>
        <span class="font-medium text-default" aria-current="page">{{ title }}</span>
      </nav>
    </header>
    <img v-if="page.cover" :src="fileUrl(page.cover.fileId)" alt="" class="block h-[30vh] max-h-[280px] min-h-[160px] w-full object-cover" :style="{ objectPosition: `50% ${page.cover.position}%` }">
    <main class="mx-auto w-full flex-1 px-5 pb-16" :class="[page.fullWidth ? 'sm:px-24' : 'max-w-[760px] sm:px-12', page.cover ? '-mt-7' : 'pt-14']">
      <PageTile :icon="page.icon" :color="page.color" size="lg" class="relative mb-5" />
      <h1 class="mb-4 text-[40px] font-bold leading-[1.15] tracking-[-0.02em] wrap-anywhere">
        {{ title }}
      </h1>
      <PublicDocument :content="page.content" :file-url="fileUrl" :page-url="pageUrl" />
      <nav v-if="page.children.length" :aria-label="t('public.subpages')" class="mt-10 border-t border-default pt-5">
        <p class="mb-2 text-[13px] font-semibold text-muted">
          {{ t('public.subpages') }}
        </p>
        <NuxtLink v-for="child in page.children" :key="child.id" :to="pageUrl(child.id)" class="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 font-medium hover:bg-muted">
          <PageTile :icon="child.icon" :color="child.color" />{{ child.title || t('page.untitled') }}
        </NuxtLink>
      </nav>
    </main>
    <footer class="flex justify-center px-5 py-8">
      <PublicMark />
    </footer>
  </div>
</template>

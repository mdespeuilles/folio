<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const { slug, list, byId, ancestors } = usePages()
const { show } = useApiError()
const query = ref('')
interface PageHit { kind: 'page' | 'similar', id: string, snippet: string }
interface RowHit { kind: 'row', id: string, databaseId: string, databaseTitle: string, icon: string, color: string, title: string, snippet: string }
/** `similar`: found by meaning, not by words. */
interface ResultItem { key: string, to: string, title: string, icon: string, color: string, path: string, snippet: string, similar: boolean }
const results = ref<(PageHit | RowHit)[]>([])
const loading = ref(false)
const active = ref(0)
const root = useTemplateRef<HTMLElement>('root')

const path = (id: string) => ancestors(id).slice(0, -1).map(page => page.title || t('page.untitled')).join(' › ')
const recent = computed<PageHit[]>(() => [...list.value].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8).map(page => ({ kind: 'page', id: page.id, snippet: '' })))
const items = computed<ResultItem[]>(() => (query.value.trim() ? results.value : recent.value).flatMap((item): ResultItem[] => {
  if (item.kind === 'row') {
    return [{
      key: item.id, to: `/t/${slug.value}/d/${item.databaseId}?row=${item.id}`, title: item.title || t('page.untitled'), icon: item.icon, color: item.color,
      path: item.databaseTitle || t('database.untitled'), snippet: item.snippet, similar: false,
    }]
  }
  // A result trashed a moment ago is no longer in the tree.
  const page = byId.value.get(item.id)
  return page ? [{ key: page.id, to: `/t/${slug.value}/p/${page.id}`, title: page.title || t('page.untitled'), icon: page.icon, color: page.color, path: path(page.id), snippet: item.snippet, similar: item.kind === 'similar' }] : []
}))
/** U+0001 and U+0002 surround the matches: split, never rendered as HTML. */
/** The first page found by meaning opens its own section. */
const firstSimilar = computed(() => items.value.findIndex(item => item.similar))
const parts = (snippet: string) => snippet.split(/[\u0001\u0002]/).map((text, index) => ({ text, match: index % 2 === 1 })) // eslint-disable-line no-control-regex

let timer: ReturnType<typeof setTimeout> | undefined
let controller: AbortController | undefined
watch(query, (value) => {
  clearTimeout(timer)
  controller?.abort()
  active.value = 0
  if (!value.trim()) { results.value = []; loading.value = false; return }
  loading.value = true
  timer = setTimeout(async () => {
    const current = controller = new AbortController()
    try {
      results.value = await $fetch(`/api/t/${slug.value}/search`, { query: { q: value }, signal: current.signal })
      active.value = 0
    }
    catch (e) { if (!current.signal.aborted) show(e) }
    finally { if (controller === current) loading.value = false }
  }, 150)
})
watch(open, (value) => {
  if (!value) return
  query.value = ''
  active.value = 0
})
watch(active, async () => {
  await nextTick()
  root.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})
function go(item: ResultItem | undefined) {
  if (!item) return
  open.value = false
  navigateTo(item.to)
}
function onKeydown(event: KeyboardEvent) {
  const count = items.value.length
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step && count) active.value = (active.value + step + count) % count
  else if (event.key === 'Enter' && !event.isComposing) go(items.value[active.value])
  else return
  event.preventDefault()
}
</script>

<template>
  <UModal v-model:open="open" :title="t('search.title')" :description="t('search.help')" :ui="{ header: 'sr-only', body: 'p-3 sm:p-3', content: 'top-[12vh] translate-y-0 max-w-xl' }">
    <template #body>
      <div ref="root">
        <UInput
          v-model="query" icon="i-lucide-search" :loading="loading" size="lg" class="w-full" autofocus :placeholder="t('search.placeholder')" :aria-label="t('search.placeholder')"
          role="combobox" aria-expanded="true" aria-controls="search-results" :aria-activedescendant="items.length ? `search-${active}` : undefined" @keydown="onKeydown"
        />
        <p class="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
          {{ t(query.trim() ? 'search.results' : 'search.recent') }}
        </p>
        <ul id="search-results" role="listbox" :aria-label="t('search.results')" class="max-h-[50vh] overflow-y-auto">
          <template v-for="(item, index) in items" :key="item.key">
            <li v-if="index === firstSimilar" role="presentation" class="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {{ t('search.similar') }}
            </li>
            <li
              :id="`search-${index}`" role="option" :aria-selected="index === active" class="flex cursor-pointer items-start gap-3 rounded-lg px-2.5 py-2 aria-selected:bg-elevated"
              @mousemove="active = index" @click="go(item)"
            >
              <PageTile :icon="item.icon" :color="item.color" class="mt-0.5" />
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="flex items-baseline gap-2"><span class="truncate font-medium">{{ item.title }}</span><span class="ml-auto shrink-0 truncate text-xs text-muted">{{ item.path }}</span></span>
                <span v-if="item.snippet" class="line-clamp-2 text-[13px] text-muted"><template v-for="(part, i) in parts(item.snippet)" :key="i"><mark v-if="part.match" class="rounded-sm bg-(--bg-yellow) text-inherit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span>
              </span>
            </li>
          </template>
        </ul>
        <p v-if="query.trim() && !loading && !items.length" role="status" class="px-2.5 py-3 text-sm text-muted">
          {{ t('search.empty') }}
        </p>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const { slug, list, byId, ancestors } = usePages()
const { show } = useApiError()
const query = ref('')
const results = ref<{ id: string, snippet: string }[]>([])
const loading = ref(false)
const active = ref(0)
const root = useTemplateRef<HTMLElement>('root')

const recent = computed(() => [...list.value].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8).map(page => ({ id: page.id, snippet: '' })))
// A result trashed a moment ago is no longer in the tree.
const items = computed(() => (query.value.trim() ? results.value : recent.value).flatMap((item) => {
  const page = byId.value.get(item.id)
  return page ? [{ ...item, page }] : []
}))
const path = (id: string) => ancestors(id).slice(0, -1).map(page => page.title || t('page.untitled')).join(' › ')
/** U+0001 and U+0002 surround the matches: split, never rendered as HTML. */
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
function go(id: string | undefined) {
  if (!id) return
  open.value = false
  navigateTo(`/t/${slug.value}/p/${id}`)
}
function onKeydown(event: KeyboardEvent) {
  const count = items.value.length
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step && count) active.value = (active.value + step + count) % count
  else if (event.key === 'Enter' && !event.isComposing) go(items.value[active.value]?.id)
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
          <li
            v-for="(item, index) in items" :id="`search-${index}`" :key="item.id" role="option" :aria-selected="index === active" class="flex cursor-pointer items-start gap-3 rounded-lg px-2.5 py-2 aria-selected:bg-elevated"
            @mousemove="active = index" @click="go(item.id)"
          >
            <PageTile :icon="item.page.icon" :color="item.page.color" class="mt-0.5" />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="flex items-baseline gap-2"><span class="truncate font-medium">{{ item.page.title || t('page.untitled') }}</span><span class="ml-auto shrink-0 truncate text-xs text-muted">{{ path(item.id) }}</span></span>
              <span v-if="item.snippet" class="line-clamp-2 text-[13px] text-muted"><template v-for="(part, i) in parts(item.snippet)" :key="i"><mark v-if="part.match" class="rounded-sm bg-(--bg-yellow) text-inherit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span>
            </span>
          </li>
        </ul>
        <p v-if="query.trim() && !loading && !items.length" role="status" class="px-2.5 py-3 text-sm text-muted">
          {{ t('search.empty') }}
        </p>
      </div>
    </template>
  </UModal>
</template>

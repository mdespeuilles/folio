<script setup lang="ts">
import type { CellValue, Field } from '@folio/db/model'

const props = defineProps<{ field: Field, value: CellValue | undefined }>()
const emit = defineEmits<{ update: [value: CellValue | null], close: [] }>()
const { t } = useI18n()
const { list, byId, ancestors, isInside, create } = usePages()
const { show } = useApiError()
const search = ref('')
const active = ref(0)
const creating = ref(false)
const selected = computed(() => (Array.isArray(props.value) ? props.value : []))
const root = computed(() => (props.field.rootPageId ? byId.value.get(props.field.rootPageId) : undefined))
const title = (id: string) => byId.value.get(id)?.title || t('page.untitled')
const path = (id: string) => ancestors(id).slice(0, -1).map(page => page.title || t('page.untitled')).join(' / ')
const found = computed(() => {
  const query = normalizeText(search.value.trim())
  const matching = list.value.filter(page => normalizeText(page.title || t('page.untitled')).includes(query) && page.id !== root.value?.id)
  // Pages of the suggested place first; a search reaches the others too.
  const inside = root.value ? matching.filter(page => isInside(page.id, root.value!.id)) : matching
  return (root.value && query ? [...inside, ...matching.filter(page => !inside.includes(page))] : inside).slice(0, 30)
})
const canCreate = computed(() => !!search.value.trim())
watch(search, () => { active.value = 0 })

function toggle(id: string) {
  const next = selected.value.includes(id) ? selected.value.filter(item => item !== id) : [...selected.value, id]
  emit('update', next.length ? next : null)
  search.value = ''
}
async function createPage() {
  if (creating.value) return
  creating.value = true
  try { toggle((await create({ parentId: root.value?.id ?? null, title: search.value.trim() })).id) }
  catch (e) { show(e) }
  creating.value = false
}
function onKeydown(event: KeyboardEvent) {
  const count = found.value.length + (canCreate.value ? 1 : 0)
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step && count) active.value = (active.value + step + count) % count
  else if (event.key === 'Enter' && !event.isComposing) {
    const page = found.value[active.value]
    if (page) toggle(page.id)
    else if (canCreate.value) createPage()
  }
  else return
  event.preventDefault()
}
</script>

<template>
  <div class="w-[300px] p-2 text-sm">
    <UInput v-model="search" autofocus icon="i-lucide-search" class="mb-1.5 w-full" :placeholder="t('page.moveSearch')" :aria-label="t('database.relation.search')" @keydown.stop="onKeydown" @keydown.esc="emit('close')" />
    <p v-if="root" class="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
      {{ t('database.relation.pagesOf', { title: title(root.id) }) }}
    </p>
    <ul role="listbox" aria-multiselectable="true" :aria-label="t('database.relation.search')" class="max-h-64 overflow-y-auto">
      <li
        v-for="(page, index) in found" :key="page.id" role="option" :aria-selected="selected.includes(page.id)" class="flex cursor-pointer items-center gap-2 rounded-[7px] px-2 py-1.5" :class="{ 'bg-folio-50': index === active }"
        @mousemove="active = index" @click="toggle(page.id)"
      >
        <PageTile :icon="page.icon" :color="page.color" size="xs" /><span class="min-w-0 flex-1 truncate">{{ page.title || t('page.untitled') }}</span>
        <span class="max-w-28 truncate text-xs text-muted">{{ path(page.id) }}</span><UIcon v-if="selected.includes(page.id)" name="i-lucide-check" class="size-4 shrink-0 text-primary" />
      </li>
      <li v-if="!found.length && !canCreate" class="px-2 py-1.5 text-muted">
        {{ t('search.empty') }}
      </li>
    </ul>
    <button
      v-if="canCreate" type="button" :disabled="creating" class="mt-1 w-full cursor-pointer border-t border-default p-2 text-left text-[13px] font-medium text-primary" :class="{ 'bg-folio-50': active === found.length }"
      @mousemove="active = found.length" @click="createPage"
    >
      {{ t('database.relation.create', { title: search.trim() }) }}
    </button>
  </div>
</template>

<script setup lang="ts">
import type { CellValue, RowLink } from '@folio/db/model'

const props = defineProps<{ target?: string, value: CellValue | null | undefined, single?: boolean }>()
const emit = defineEmits<{ update: [value: CellValue | null, rows: RowLink[]], close: [] }>()
const { t } = useI18n()
const { rows, status } = useDatabaseRowLinks(() => props.target)
const search = ref('')
const limit = ref(50)
const selected = computed(() => new Set(Array.isArray(props.value) ? props.value : typeof props.value === 'string' ? [props.value] : []))
const fold = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const title = (row: RowLink) => row.title || t('database.row.untitled')
const found = computed(() => {
  const query = fold(search.value.trim())
  const matches = rows.value.filter(row => fold(title(row)).includes(query))
  return [...matches.filter(row => selected.value.has(row.id)), ...matches.filter(row => !selected.value.has(row.id))]
})
watch(search, () => { limit.value = 50 })
function toggle(row: RowLink) {
  const wasSelected = selected.value.has(row.id)
  if (props.single) {
    emit('update', wasSelected ? null : row.id, wasSelected ? [] : [row])
    emit('close')
    return
  }
  const ids = [...selected.value]
  emit('update', wasSelected ? ids.filter(id => id !== row.id) : [...ids, row.id], wasSelected ? [] : [row])
}
</script>

<template>
  <div class="w-72 max-w-[85vw] p-2" @keydown.esc.stop="emit('close')">
    <UInput v-model="search" autofocus class="mb-1.5 w-full" :placeholder="t('database.rowRelation.search')" :aria-label="t('database.rowRelation.search')" @keydown.stop @keydown.esc.stop="emit('close')" @keydown.enter.prevent="found[0] && toggle(found[0])" />
    <p v-if="status === 'pending' || status === 'error' || !found.length" class="px-2 py-1 text-sm text-muted" role="status">
      {{ t(status === 'pending' ? 'database.rowRelation.loading' : status === 'error' ? 'database.rowRelation.unavailable' : 'database.rowRelation.noRows') }}
    </p>
    <div v-else class="max-h-64 overflow-y-auto">
      <button v-for="row in found.slice(0, limit)" :key="row.id" type="button" class="database-item w-full" :aria-pressed="selected.has(row.id)" @click="toggle(row)">
        <UIcon :name="selected.has(row.id) ? 'i-lucide-check' : 'i-lucide-link-2'" class="size-4 shrink-0 text-muted" /><span class="truncate">{{ title(row) }}</span>
      </button>
      <button v-if="found.length > limit" type="button" class="database-item w-full text-muted" @click="limit += 50">
        {{ t('database.rowRelation.more') }}
      </button>
    </div>
  </div>
</template>

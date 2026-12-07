<script setup lang="ts">
import type { Field, Lookup } from '@folio/db/model'

const props = defineProps<{ fields: Field[], value?: Lookup }>()
const emit = defineEmits<{ select: [lookup: Lookup] }>()
const { t } = useI18n()
const { slug } = usePages()
const relations = computed(() => props.fields.filter(field => field.type === 'rowRelation' && field.targetDatabaseId))
const relationId = ref(props.value?.relationFieldId ?? '')
const target = computed(() => relations.value.find(field => field.id === relationId.value)?.targetDatabaseId)
const columns = shallowRef<Field[]>([])
const status = ref<'idle' | 'pending' | 'success' | 'error'>('idle')

watch([slug, target], async ([team, databaseId], _previous, onCleanup) => {
  columns.value = []
  status.value = 'idle'
  if (!databaseId) return
  const request = new AbortController()
  onCleanup(() => request.abort())
  status.value = 'pending'
  try {
    const fields = await $fetch<Field[]>(`/api/t/${team}/databases/${databaseId}/fields`, { signal: request.signal })
    if (!request.signal.aborted) {
      columns.value = fields.filter(field => field.type !== 'lookup')
      status.value = 'success'
    }
  }
  catch { if (!request.signal.aborted) status.value = 'error' }
}, { immediate: true })

const columnId = computed(() => props.value?.relationFieldId === relationId.value ? props.value?.sourceFieldId ?? '' : '')
const unavailable = computed(() => columnId.value && !columns.value.some(field => field.id === columnId.value))
</script>

<template>
  <div class="flex flex-col gap-2">
    <label class="flex flex-col gap-1">
      <span class="text-muted">{{ t('database.lookup.relation') }}</span>
      <select v-model="relationId" class="database-select w-full" :disabled="!relations.length">
        <option value="" disabled>{{ t(relations.length ? 'database.lookup.chooseRelation' : 'database.lookup.noRelation') }}</option>
        <option v-if="relationId && !target" :value="relationId" disabled>{{ t('database.lookup.missingRelation') }}</option>
        <option v-for="field in relations" :key="field.id" :value="field.id">{{ field.name || t('database.field.unnamed') }}</option>
      </select>
    </label>
    <label v-if="target" class="flex flex-col gap-1">
      <span class="text-muted">{{ t('database.lookup.column') }}</span>
      <select class="database-select w-full" :value="columnId" :disabled="status !== 'success'" @change="emit('select', { relationFieldId: relationId, sourceFieldId: ($event.target as HTMLSelectElement).value })">
        <option value="" disabled>{{ t(status === 'pending' ? 'database.rowRelation.loading' : status === 'error' ? 'database.rowRelation.unavailable' : 'database.lookup.chooseColumn') }}</option>
        <option v-if="unavailable" :value="columnId" disabled>{{ t(status === 'pending' ? 'database.rowRelation.loading' : 'database.lookup.missingColumn') }}</option>
        <option v-for="column in columns" :key="column.id" :value="column.id">{{ column.name || t('database.field.unnamed') }}</option>
      </select>
    </label>
  </div>
</template>

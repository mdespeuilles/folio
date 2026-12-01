<script setup lang="ts">
import type { Field, Sort, View } from '@folio/db/model'

const props = defineProps<{ db: DatabaseHandle, view: View, fields: Field[] }>()
const { t } = useI18n()
const sorts = computed(() => props.view.sorts)
const free = computed(() => props.fields.filter(field => !sorts.value.some(sort => sort.fieldId === field.id)))
const save = (next: Sort[]) => props.db.putView({ ...props.view, sorts: next })
const patch = (index: number, change: Partial<Sort>) => save(sorts.value.map((sort, i) => (i === index ? { ...sort, ...change } : sort)))
</script>

<template>
  <div class="flex w-[min(92vw,380px)] flex-col gap-2 p-3 text-sm">
    <div v-for="(sort, index) in sorts" :key="sort.fieldId" class="flex items-center gap-1.5">
      <select class="database-select min-w-0 flex-1" :value="sort.fieldId" :aria-label="t('database.filter.field')" @change="patch(index, { fieldId: ($event.target as HTMLSelectElement).value })">
        <option v-for="field in fields.filter(item => item.id === sort.fieldId || free.includes(item))" :key="field.id" :value="field.id">{{ field.name }}</option>
      </select>
      <select class="database-select" :value="sort.direction" :aria-label="t('database.sort.direction')" @change="patch(index, { direction: ($event.target as HTMLSelectElement).value as 'asc' | 'desc' })">
        <option value="asc">{{ t('database.sort.asc') }}</option><option value="desc">{{ t('database.sort.desc') }}</option>
      </select>
      <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('database.sort.remove')" @click="save(sorts.filter((_, i) => i !== index))" />
    </div>
    <UButton v-if="free.length" size="sm" color="neutral" variant="ghost" icon="i-lucide-plus" class="self-start" @click="save([...sorts, { fieldId: free[0]!.id, direction: 'asc' }])">
      {{ t('database.sort.add') }}
    </UButton>
  </div>
</template>

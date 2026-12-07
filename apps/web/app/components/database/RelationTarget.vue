<script setup lang="ts">
const props = defineProps<{ databaseId: string, target?: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const { t } = useI18n()
const { list } = useDatabases()
const targets = shallowRef<DatabaseSummaryItem[]>([])
const status = ref<'pending' | 'success' | 'error'>('pending')
onMounted(async () => {
  try {
    targets.value = (await list()).filter(database => database.id !== props.databaseId)
    status.value = 'success'
  }
  catch { status.value = 'error' }
})
</script>

<template>
  <label class="flex flex-col gap-1">
    <span class="text-muted">{{ t('database.rowRelation.target') }}</span>
    <select class="database-select w-full" :value="target ?? ''" :disabled="!!target || status !== 'success' || !targets.length" @change="emit('select', ($event.target as HTMLSelectElement).value)">
      <option value="" disabled>{{ t(status === 'pending' ? 'database.rowRelation.loading' : status === 'error' ? 'database.rowRelation.unavailable' : targets.length ? 'database.rowRelation.chooseTarget' : 'database.rowRelation.noTarget') }}</option>
      <option v-if="target && !targets.some(row => row.id === target)" :value="target">{{ t(status === 'pending' ? 'database.rowRelation.loading' : 'database.rowRelation.unavailable') }}</option>
      <option v-for="database in targets" :key="database.id" :value="database.id">{{ database.title || t('database.untitled') }}</option>
    </select>
  </label>
</template>

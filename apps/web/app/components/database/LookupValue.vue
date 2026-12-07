<script setup lang="ts">
import type { CellValue, LookupSource } from '@folio/db/model'

const props = defineProps<{ fieldId: string, values?: CellValue[], compact?: boolean }>()
const { t } = useI18n()
const sources = inject(DATABASE_LOOKUP_SOURCES, ref<Record<string, LookupSource>>({}))
const source = computed(() => sources.value[props.fieldId]?.field)
const shown = computed(() => props.compact ? props.values?.slice(0, 3) : props.values)
const remaining = computed(() => (props.values?.length ?? 0) - (shown.value?.length ?? 0))
</script>

<template>
  <span v-if="source && shown?.length" class="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1">
    <span v-for="(value, index) in shown" :key="index" class="inline-flex min-w-0 max-w-full items-center gap-1" :class="{ 'border-s border-default ps-1.5': index }">
      <UIcon v-if="value === false && source.type === 'checkbox'" name="i-lucide-square" class="size-4 text-muted" :aria-label="t('database.unchecked')" />
      <DatabaseValue v-else :field="source" :value="value" :compact="compact" />
    </span>
    <span v-if="remaining > 0" class="text-muted">{{ t('database.rowRelation.remaining', { count: remaining }) }}</span>
  </span>
</template>

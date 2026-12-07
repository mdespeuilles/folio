<script setup lang="ts">
import type { Field, Row } from '@folio/db/model'

const props = defineProps<{ fields: Field[], rows: Row[], editable: boolean }>()
const emit = defineEmits<{ open: [rowId: string], add: [] }>()
const { t } = useI18n()
const PAGE = 100
const limit = ref(PAGE)
const visible = computed(() => props.rows.slice(0, limit.value))
</script>

<template>
  <div>
    <ul class="divide-y divide-muted text-sm">
      <li v-for="row in visible" :key="row.id" class="relative flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-2 py-2 hover:bg-muted">
        <button type="button" class="min-w-32 flex-1 cursor-pointer truncate text-left font-medium after:absolute after:inset-0" @click="emit('open', row.id)">
          {{ row.values[fields[0]!.id] ?? t('page.untitled') }}
        </button>
        <span v-for="field in fields.slice(1).filter(item => row.values[item.id] !== undefined || row.lookups?.[item.id]?.length)" :key="field.id" class="relative max-w-60 text-[13px] text-toned" :title="field.name">
          <DatabaseLookupValue v-if="field.type === 'lookup'" :field-id="field.id" :values="row.lookups?.[field.id]" compact />
          <DatabaseValue v-else :field="field" :value="row.values[field.id]" compact />
        </span>
      </li>
    </ul>
    <button v-if="rows.length > limit" type="button" class="cursor-pointer px-2 py-2 text-sm text-primary" @click="limit += PAGE">
      {{ t('database.more', { n: rows.length - limit }) }}
    </button>
    <button v-if="editable" type="button" class="flex w-full cursor-pointer items-center gap-1.5 px-2 py-2 text-sm text-muted" @click="emit('add')">
      <UIcon name="i-lucide-plus" class="size-4" />{{ t('database.row.new') }}
    </button>
  </div>
</template>

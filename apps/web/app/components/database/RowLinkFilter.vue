<script setup lang="ts">
import type { RowLink } from '@folio/db/model'

const props = defineProps<{ target?: string, value: string }>()
const emit = defineEmits<{ update: [id: string | null] }>()
const { t } = useI18n()
const known = inject(DATABASE_ROW_LINKS, ref(new Map()))
const chosen = shallowRef<RowLink>()
const open = ref(false)
const title = computed(() => {
  const row = known.value.get(props.value) ?? (chosen.value?.id === props.value ? chosen.value : undefined)
  return row ? row.title || t('database.row.untitled') : t(props.value ? 'database.rowRelation.selected' : 'database.filter.choose')
})
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start' }">
    <button type="button" class="database-select max-w-44 truncate" :aria-label="t('database.filter.value')">{{ title }}</button>
    <template #content>
      <DatabaseRowLinkPicker :target="target" :value="value" single @update="(id, rows) => { chosen = rows[0]; emit('update', typeof id === 'string' ? id : null) }" @close="open = false" />
      <button v-if="value" type="button" class="database-item w-full border-t border-default text-muted" @click="emit('update', null); open = false">
        {{ t('database.rowRelation.clear') }}
      </button>
    </template>
  </UPopover>
</template>

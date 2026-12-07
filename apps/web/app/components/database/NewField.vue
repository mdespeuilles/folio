<script setup lang="ts">
import { FIELD_TYPES, type Field, type FieldType } from '@folio/db/model'

const props = defineProps<{ db: DatabaseHandle }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const name = ref('')
const configuring = ref<'rowRelation' | 'lookup'>()
function add(type: FieldType, config: Pick<Field, 'targetDatabaseId' | 'lookup'> = {}) {
  if ((type === 'rowRelation' && !config.targetDatabaseId) || (type === 'lookup' && !config.lookup)) { configuring.value = type; return }
  props.db.putField({ id: crypto.randomUUID(), name: name.value.trim() || t(`database.types.${type}`), type, ...(type === 'currency' ? { currency: 'EUR' } : {}), ...(['select', 'multiSelect'].includes(type) ? { options: [] } : {}), ...(type === 'relation' ? { rootPageId: null } : {}), ...config })
  emit('close')
}
</script>

<template>
  <div class="w-60 p-2.5 text-sm">
    <UInput v-model="name" autofocus maxlength="100" class="mb-2 w-full" :placeholder="t('database.field.name')" :aria-label="t('database.field.name')" @keydown.stop @keydown.enter.prevent="!configuring && add('text')" @keydown.esc="emit('close')" />
    <DatabaseRelationTarget v-if="configuring === 'rowRelation'" :database-id="db.data.value!.id" @select="targetDatabaseId => add('rowRelation', { targetDatabaseId })" />
    <DatabaseLookupTarget v-else-if="configuring === 'lookup'" :fields="db.data.value!.fields" @select="lookup => add('lookup', { lookup })" />
    <template v-else>
      <p class="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{{ t('database.field.type') }}</p>
      <button v-for="type in FIELD_TYPES" :key="type" type="button" class="database-item" @click="add(type)">
        <UIcon :name="FIELD_ICONS[type]" class="size-4 text-muted" />{{ t(`database.types.${type}`) }}
      </button>
    </template>
  </div>
</template>

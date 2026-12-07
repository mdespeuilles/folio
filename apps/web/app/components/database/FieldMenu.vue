<script setup lang="ts">
import { CURRENCIES, type Field, FIELD_TYPES, type FieldType, SUMMARIES, type Summary, type View } from '@folio/db/model'

const props = defineProps<{ db: DatabaseHandle, field: Field, view: View }>()
const emit = defineEmits<{ close: [], remove: [] }>()
const { t } = useI18n()
const { list, byId } = usePages()
const fields = computed(() => props.db.data.value?.fields ?? [])
const index = computed(() => fields.value.findIndex(item => item.id === props.field.id))
const isTitle = computed(() => index.value === 0)
const name = ref(props.field.name)
const configuring = ref<'rowRelation' | 'lookup'>()
const save = (patch: Partial<Field>) => props.db.putField({ ...props.field, ...patch })
function rename() {
  const value = name.value.trim()
  if (value && value !== props.field.name) save({ name: value })
}
onBeforeUnmount(rename)
function setType(type: FieldType, config: Pick<Field, 'targetDatabaseId' | 'lookup'> = {}) {
  configuring.value = undefined
  if (type === props.field.type) {
    if (config.lookup) save({ lookup: config.lookup })
    return
  }
  if ((type === 'rowRelation' && !config.targetDatabaseId) || (type === 'lookup' && !config.lookup)) { configuring.value = type; return }
  const { id, options } = props.field
  const keep = (type === 'select' || type === 'multiSelect') && options ? { options } : {}
  props.db.putField({ id, name: name.value.trim() || props.field.name, type, ...keep, ...config })
}
const patchView = (patch: Partial<View>) => props.db.putView({ ...props.view, ...patch })
const sort = (direction: 'asc' | 'desc') => { patchView({ sorts: [{ fieldId: props.field.id, direction }] }); emit('close') }
function setSummary(value: string) {
  const { [props.field.id]: _old, ...rest } = props.view.summaries
  patchView({ summaries: value ? { ...rest, [props.field.id]: value as Summary } : rest })
}
const summaries = computed(() => SUMMARIES.filter(item => item === 'count' || props.field.type === 'number' || props.field.type === 'currency'))
const move = (by: number) => { props.db.putField({ ...props.field }, index.value + by); emit('close') }
</script>

<template>
  <div class="flex w-64 flex-col gap-2 p-2.5 text-sm">
    <UInput v-model="name" maxlength="100" autofocus :aria-label="t('database.field.name')" @keydown.stop @keydown.enter.prevent="emit('close')" @keydown.esc="emit('close')" />
    <label v-if="!isTitle" class="flex items-center justify-between gap-2"><span class="text-muted">{{ t('database.field.type') }}</span>
      <select :aria-label="t('database.field.type')" class="database-select" :value="configuring ?? field.type" @change="setType(($event.target as HTMLSelectElement).value as FieldType)">
        <option v-for="type in FIELD_TYPES" :key="type" :value="type">{{ t(`database.types.${type}`) }}</option>
      </select></label>
    <DatabaseRelationTarget v-if="(configuring ?? field.type) === 'rowRelation'" :database-id="db.data.value!.id" :target="field.targetDatabaseId" @select="targetDatabaseId => setType('rowRelation', { targetDatabaseId })" />
    <DatabaseLookupTarget v-if="(configuring ?? field.type) === 'lookup'" :fields="fields" :value="field.lookup" @select="lookup => setType('lookup', { lookup })" />
    <label v-if="field.type === 'text' && !isTitle" class="flex items-center justify-between gap-2"><span class="text-muted">{{ t('database.field.multiline') }}</span>
      <USwitch :model-value="!!field.multiline" :aria-label="t('database.field.multiline')" @update:model-value="value => save({ multiline: value || undefined })" /></label>
    <label v-if="field.type === 'currency'" class="flex items-center justify-between gap-2"><span class="text-muted">{{ t('database.field.currency') }}</span>
      <select :aria-label="t('database.field.currency')" class="database-select" :value="field.currency" @change="save({ currency: ($event.target as HTMLSelectElement).value })">
        <option v-for="currency in CURRENCIES" :key="currency" :value="currency">{{ currency }}</option>
      </select></label>
    <label v-if="field.type === 'relation'" class="flex items-center justify-between gap-2"><span class="shrink-0 text-muted">{{ t('database.field.root') }}</span>
      <select :aria-label="t('database.field.root')" class="database-select min-w-0" :value="field.rootPageId ?? ''" @change="save({ rootPageId: ($event.target as HTMLSelectElement).value || null })">
        <option value="">{{ t('database.field.anyPage') }}</option>
        <option v-if="field.rootPageId && !byId.has(field.rootPageId)" :value="field.rootPageId">{{ t('editor.pageLink.missing') }}</option>
        <option v-for="page in list" :key="page.id" :value="page.id">{{ page.title || t('page.untitled') }}</option>
      </select></label>
    <label v-if="view.type === 'table'" class="flex items-center justify-between gap-2"><span class="text-muted">{{ t('database.field.summary') }}</span>
      <select :aria-label="t('database.field.summary')" class="database-select" :value="view.summaries[field.id] ?? ''" @change="setSummary(($event.target as HTMLSelectElement).value)">
        <option value="">{{ t('database.summaries.none') }}</option>
        <option v-for="summary in summaries" :key="summary" :value="summary">{{ t(`database.summaries.${summary}`) }}</option>
      </select></label>
    <div class="flex flex-col border-t border-default pt-1.5">
      <button type="button" class="database-item" @click="sort('asc')"><UIcon name="i-lucide-arrow-up" class="size-4" />{{ t('database.sort.asc') }}</button>
      <button type="button" class="database-item" @click="sort('desc')"><UIcon name="i-lucide-arrow-down" class="size-4" />{{ t('database.sort.desc') }}</button>
      <template v-if="!isTitle">
        <button v-if="index > 1" type="button" class="database-item" @click="move(-1)"><UIcon name="i-lucide-arrow-left" class="size-4" />{{ t('database.field.left') }}</button>
        <button v-if="index < fields.length - 1" type="button" class="database-item" @click="move(1)"><UIcon name="i-lucide-arrow-right" class="size-4" />{{ t('database.field.right') }}</button>
        <button type="button" class="database-item" @click="patchView({ hidden: [...view.hidden, field.id] }); emit('close')"><UIcon name="i-lucide-eye-off" class="size-4" />{{ t('database.field.hide') }}</button>
        <button type="button" class="database-item text-error" @click="emit('remove'); emit('close')"><UIcon name="i-lucide-trash-2" class="size-4" />{{ t('database.field.remove') }}</button>
      </template>
    </div>
  </div>
</template>

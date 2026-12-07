<script setup lang="ts">
import { type CellValue, type Field, type FilterCondition, type FilterOperator, OPERATORS, parseNumber, type View } from '@folio/db/model'

const props = defineProps<{ db: DatabaseHandle, view: View, fields: Field[] }>()
const { t } = useI18n()
const { list } = usePages()
const filter = computed(() => props.view.filter)
const save = (conditions: FilterCondition[], match = filter.value.match) => {
  props.db.forgetAdded()
  props.db.putView({ ...props.view, filter: { match, conditions } })
}
const fieldOf = (id: string) => props.fields.find(field => field.id === id)
const initial = (field: Field): CellValue | null => (field.type === 'checkbox' ? true : null)
function add() {
  const field = props.fields[0]!
  save([...filter.value.conditions, { id: crypto.randomUUID(), fieldId: field.id, operator: OPERATORS[field.type][0]!, value: initial(field) }])
}
const patch = (id: string, change: Partial<FilterCondition>) => save(filter.value.conditions.map(item => (item.id === id ? { ...item, ...change } : item)))
function setField(id: string, fieldId: string) {
  const field = fieldOf(fieldId)!
  patch(id, { fieldId, operator: OPERATORS[field.type][0]!, value: initial(field) })
}
const dates = new Set(['gt', 'gte', 'lt', 'lte', 'is', 'isNot'])
const operatorLabel = (field: Field, operator: FilterOperator) => t(field.type === 'date' && dates.has(operator) ? `database.operators.date.${operator}` : `database.operators.${operator}`)
const needsValue = (operator: FilterOperator) => operator !== 'empty' && operator !== 'notEmpty'
const single = (value: CellValue | null | undefined) => (Array.isArray(value) ? value[0] ?? '' : value === null || value === undefined ? '' : String(value))
</script>

<template>
  <div class="flex w-[min(92vw,560px)] flex-col gap-2 p-3 text-sm">
    <label v-if="filter.conditions.length > 1" class="flex items-center gap-2 text-muted">{{ t('database.filter.match') }}
      <select class="database-select" :value="filter.match" @change="save(filter.conditions, ($event.target as HTMLSelectElement).value as 'all' | 'any')">
        <option value="all">{{ t('database.filter.all') }}</option><option value="any">{{ t('database.filter.any') }}</option>
      </select></label>
    <div v-for="condition in filter.conditions" :key="condition.id" class="flex flex-wrap items-center gap-1.5">
      <template v-if="fieldOf(condition.fieldId)">
        <select class="database-select max-w-40" :value="condition.fieldId" :aria-label="t('database.filter.field')" @change="setField(condition.id, ($event.target as HTMLSelectElement).value)">
          <option v-for="field in fields" :key="field.id" :value="field.id">{{ field.name }}</option>
        </select>
        <select class="database-select" :value="condition.operator" :aria-label="t('database.filter.operator')" @change="patch(condition.id, { operator: ($event.target as HTMLSelectElement).value as FilterOperator })">
          <option v-for="operator in OPERATORS[fieldOf(condition.fieldId)!.type]" :key="operator" :value="operator">{{ operatorLabel(fieldOf(condition.fieldId)!, operator) }}</option>
        </select>
        <template v-if="needsValue(condition.operator)">
          <select v-if="fieldOf(condition.fieldId)!.type === 'checkbox'" class="database-select" :value="String(condition.value === true)" :aria-label="t('database.filter.value')" @change="patch(condition.id, { value: ($event.target as HTMLSelectElement).value === 'true' })">
            <option value="true">{{ t('database.checked') }}</option><option value="false">{{ t('database.unchecked') }}</option>
          </select>
          <select v-else-if="['select', 'multiSelect'].includes(fieldOf(condition.fieldId)!.type)" class="database-select max-w-44" :value="single(condition.value)" :aria-label="t('database.filter.value')" @change="patch(condition.id, { value: ($event.target as HTMLSelectElement).value || null })">
            <option value="">{{ t('database.filter.choose') }}</option><option v-for="option in fieldOf(condition.fieldId)!.options" :key="option.id" :value="option.id">{{ option.name }}</option>
          </select>
          <select v-else-if="fieldOf(condition.fieldId)!.type === 'relation'" class="database-select max-w-44" :value="single(condition.value)" :aria-label="t('database.filter.value')" @change="patch(condition.id, { value: ($event.target as HTMLSelectElement).value || null })">
            <option value="">{{ t('database.filter.choose') }}</option><option v-for="page in list" :key="page.id" :value="page.id">{{ page.title || t('page.untitled') }}</option>
          </select>
          <DatabaseRowLinkFilter v-else-if="fieldOf(condition.fieldId)!.type === 'rowRelation'" :target="fieldOf(condition.fieldId)!.targetDatabaseId" :value="single(condition.value)" @update="value => patch(condition.id, { value })" />
          <input
            v-else class="database-select min-w-0 flex-1" :type="fieldOf(condition.fieldId)!.type === 'date' ? 'date' : 'text'" :value="single(condition.value)" :aria-label="t('database.filter.value')" @keydown.stop
            @change="patch(condition.id, { value: ['number', 'currency'].includes(fieldOf(condition.fieldId)!.type) ? parseNumber(($event.target as HTMLInputElement).value) : ($event.target as HTMLInputElement).value || null })"
          >
        </template>
      </template>
      <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" class="ml-auto" :aria-label="t('database.filter.remove')" @click="save(filter.conditions.filter(item => item.id !== condition.id))" />
    </div>
    <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-plus" class="self-start" @click="add">
      {{ t('database.filter.add') }}
    </UButton>
  </div>
</template>

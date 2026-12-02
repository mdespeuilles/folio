<script setup lang="ts">
import { type Field, type FieldOption, isFileField } from '@folio/db/model'

const props = defineProps<{ db: DatabaseHandle, editable: boolean }>()
const rowId = defineModel<string | null>({ required: true })
const { t } = useI18n()
const open = computed({ get: () => !!rowId.value && !!row.value, set: (value) => { if (!value) rowId.value = null } })
const row = computed(() => props.db.data.value?.rows.find(item => item.id === rowId.value))
const fields = computed(() => props.db.data.value?.fields ?? [])
const picking = ref<string>()
const isTyped = (field: Field) => ['text', 'number', 'currency', 'date', 'url'].includes(field.type)
const setOptions = (field: Field, options: FieldOption[], removed: string[]) => props.db.putField({ ...field, options }, undefined, removed)
</script>

<template>
  <UModal v-model:open="open" :title="t('database.row.title')" :description="db.data.value?.title || t('database.untitled')" :ui="{ content: 'max-w-xl' }">
    <template #body>
      <dl v-if="row" class="flex flex-col gap-3 text-sm">
        <div v-for="field in fields" :key="field.id" class="grid grid-cols-[9rem_1fr] items-start gap-3">
          <dt class="flex min-w-0 items-center gap-1.5 pt-1.5 text-muted">
            <UIcon :name="FIELD_ICONS[field.type]" class="size-4 shrink-0" /><span class="truncate">{{ field.name || t('database.field.unnamed') }}</span>
          </dt>
          <dd class="min-w-0">
            <template v-if="!editable">
              <DatabaseValue :field="field" :value="row.values[field.id]" />
            </template>
            <input v-else-if="field.type === 'checkbox'" type="checkbox" class="mt-2 size-4 accent-folio-500" :checked="row.values[field.id] === true" :aria-label="field.name" @change="db.setValue(row.id, field.id, ($event.target as HTMLInputElement).checked)">
            <div v-else-if="isTyped(field)" class="rounded-md border border-default px-2.5 py-1.5 focus-within:border-folio-400">
              <DatabaseValueInput :key="row.id" :field="field" :value="row.values[field.id]" :label="field.name" :multiline="field.type === 'text'" @commit="next => db.setValue(row!.id, field.id, next)" />
            </div>
            <UPopover v-else :open="picking === field.id" :content="{ align: 'start' }" @update:open="value => picking = value ? field.id : undefined">
              <div role="button" tabindex="0" class="min-h-8 cursor-pointer rounded-md border border-default px-2 py-1 hover:bg-muted" :aria-label="field.name" @keydown.enter.prevent="picking = field.id" @keydown.space.prevent="picking = field.id">
                <DatabaseValue :field="field" :value="row.values[field.id]" />
              </div>
              <template #content>
                <DatabaseRelationPicker v-if="field.type === 'relation'" :field="field" :value="row.values[field.id]" @update="next => db.setValue(row!.id, field.id, next)" @close="picking = undefined" />
                <DatabaseFilePicker v-else-if="isFileField(field)" :field="field" :value="row.values[field.id]" :page-id="db.data.value!.pageId" @update="(next, files) => db.setValue(row!.id, field.id, next, files)" @close="picking = undefined" />
                <DatabaseOptionPicker v-else :field="field" :value="row.values[field.id]" editable @update="next => db.setValue(row!.id, field.id, next)" @options="(options, removed) => setOptions(field, options, removed)" @close="picking = undefined" />
              </template>
            </UPopover>
          </dd>
        </div>
      </dl>
    </template>
  </UModal>
</template>

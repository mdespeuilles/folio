<script setup lang="ts">
import type { Field, View } from '@folio/db/model'

const props = defineProps<{ db: DatabaseHandle, view: View, fields: Field[] }>()
const { t } = useI18n()
const toggle = (id: string) => props.db.putView({ ...props.view, hidden: props.view.hidden.includes(id) ? props.view.hidden.filter(item => item !== id) : [...props.view.hidden, id] })
</script>

<template>
  <div class="flex w-60 flex-col p-2 text-sm">
    <label v-for="(field, index) in fields" :key="field.id" class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-elevated">
      <input type="checkbox" class="size-4 accent-folio-500" :checked="!view.hidden.includes(field.id)" :disabled="!index" @change="toggle(field.id)">
      <UIcon :name="FIELD_ICONS[field.type]" class="size-4 text-muted" /><span class="truncate">{{ field.name || t('database.field.unnamed') }}</span>
    </label>
  </div>
</template>

<script setup lang="ts">
import { type CellValue, type Field, type FieldOption, OPTION_COLORS } from '@folio/db/model'

const props = defineProps<{ field: Field, value: CellValue | undefined, editable: boolean }>()
const emit = defineEmits<{ update: [value: CellValue | null], options: [options: FieldOption[], removed: string[]], close: [] }>()
const { t } = useI18n()
const multiple = computed(() => props.field.type === 'multiSelect')
const selected = computed(() => (Array.isArray(props.value) ? props.value : props.value ? [String(props.value)] : []))
const search = ref('')
const active = ref(0)
const editing = ref<string>()
const options = computed(() => props.field.options ?? [])
const found = computed(() => options.value.filter(option => normalizeText(option.name).includes(normalizeText(search.value.trim()))))
const canCreate = computed(() => !!search.value.trim() && !options.value.some(option => option.name.toLowerCase() === search.value.trim().toLowerCase()))
watch(search, () => { active.value = 0 })

function choose(id: string) {
  const has = selected.value.includes(id)
  if (!multiple.value) { emit('update', has ? null : id); emit('close'); return }
  emit('update', has ? selected.value.filter(item => item !== id) : [...selected.value, id])
  search.value = ''
}
async function create() {
  const option: FieldOption = { id: crypto.randomUUID(), name: search.value.trim().slice(0, 100), color: OPTION_COLORS[options.value.length % OPTION_COLORS.length]! }
  emit('options', [...options.value, option], [])
  await nextTick()
  choose(option.id)
}
function patch(id: string, change: Partial<FieldOption>) {
  emit('options', options.value.map(option => (option.id === id ? { ...option, ...change } : option)), [])
}
function remove(id: string) {
  editing.value = undefined
  emit('options', options.value.filter(option => option.id !== id), [id])
}
function onKeydown(event: KeyboardEvent) {
  const count = found.value.length + (canCreate.value ? 1 : 0)
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step && count) active.value = (active.value + step + count) % count
  else if (event.key === 'Enter' && !event.isComposing) {
    const option = found.value[active.value]
    if (option) choose(option.id)
    else if (canCreate.value) create()
  }
  else if (event.key === 'Backspace' && !search.value && selected.value.length) emit('update', selected.value.slice(0, -1).length ? selected.value.slice(0, -1) : null)
  else return
  event.preventDefault()
}
</script>

<template>
  <div class="w-72 p-2 text-sm">
    <UInput v-model="search" autofocus class="mb-1.5 w-full" :placeholder="t('database.options.search')" :aria-label="t('database.options.search')" @keydown.stop="onKeydown" @keydown.esc="emit('close')" />
    <ul role="listbox" :aria-label="field.name" :aria-multiselectable="multiple" class="max-h-64 overflow-y-auto">
      <li v-for="(option, index) in found" :key="option.id" class="group/option">
        <div class="flex items-center gap-2 rounded-lg px-2 py-1.5" :class="{ 'bg-elevated': index === active }" @mousemove="active = index">
          <button type="button" role="option" :aria-selected="selected.includes(option.id)" class="flex min-w-0 flex-1 cursor-pointer items-center" @click="choose(option.id)">
            <DatabaseOption :option="option" /><UIcon v-if="selected.includes(option.id)" name="i-lucide-check" class="ml-auto size-4 text-primary" />
          </button>
          <button
            v-if="editable" type="button" class="flex cursor-pointer rounded p-0.5 opacity-0 hover:bg-accented focus-visible:opacity-100 group-hover/option:opacity-100" :aria-expanded="editing === option.id"
            :aria-label="t('database.options.edit', { name: option.name })" @click="editing = editing === option.id ? undefined : option.id"
          >
            <UIcon name="i-lucide-ellipsis" class="size-4" />
          </button>
        </div>
        <div v-if="editing === option.id" class="mb-1 rounded-lg border border-default p-2">
          <UInput :model-value="option.name" size="sm" maxlength="100" class="mb-2 w-full" :aria-label="t('database.options.name')" @keydown.stop @change="event => { const name = (event.target as HTMLInputElement).value.trim(); if (name) patch(option.id, { name }) }" />
          <div class="flex items-center gap-1">
            <button
              v-for="color in OPTION_COLORS" :key="color" type="button" :aria-label="t(`editor.colors.${color}`)" :aria-pressed="option.color === color" class="size-5 cursor-pointer rounded-md outline-offset-1 aria-pressed:outline-2 aria-pressed:outline-ink-700"
              :style="{ background: `var(--bg-${color})`, border: `1px solid var(--text-${color})` }" @click="patch(option.id, { color })"
            />
            <UButton size="xs" color="error" variant="ghost" icon="i-lucide-trash-2" class="ml-auto" :aria-label="t('database.options.remove', { name: option.name })" @click="remove(option.id)" />
          </div>
        </div>
      </li>
      <li v-if="canCreate && editable">
        <button type="button" class="w-full cursor-pointer rounded-lg px-2 py-1.5 text-left font-medium text-primary" :class="{ 'bg-elevated': active === found.length }" @mousemove="active = found.length" @click="create">
          {{ t('database.options.create', { name: search.trim() }) }}
        </button>
      </li>
      <li v-if="!found.length && !canCreate" class="px-2 py-1.5 text-muted">
        {{ t('database.options.empty') }}
      </li>
    </ul>
  </div>
</template>

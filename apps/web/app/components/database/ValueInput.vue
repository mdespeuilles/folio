<script setup lang="ts">
import { type CellValue, type Field, LIMITS, parseNumber } from '@folio/db/model'

/** Text, number, amount, date and URL: typed, then written when leaving the field. */
const props = defineProps<{ field: Field, value: CellValue | undefined, label: string, initial?: string, autofocus?: boolean, multiline?: boolean }>()
const emit = defineEmits<{ commit: [value: CellValue | null], leave: [direction: 'down' | 'next' | 'previous' | 'stay'] }>()
const numeric = computed(() => props.field.type === 'number' || props.field.type === 'currency')
const { locale } = useI18n()
const shown = () => (props.value === undefined ? '' : numeric.value ? String(props.value).replace('.', locale.value === 'fr' ? ',' : '.') : String(props.value))
const draft = ref(props.initial ?? shown())
const input = useTemplateRef<HTMLInputElement | HTMLTextAreaElement>('input')
let done = false
let focused = false
watch(() => props.value, () => { if (!focused) draft.value = shown() })
onMounted(() => {
  if (!props.autofocus) return
  input.value?.focus({ preventScroll: true })
  if (props.initial === undefined && props.field.type !== 'date') input.value?.select()
})

function commit() {
  const text = draft.value.trim()
  if (text === shown().trim()) return
  if (!text) { emit('commit', null); return }
  if (!numeric.value) { emit('commit', props.multiline ? draft.value : text); return }
  const number = parseNumber(text)
  if (number === null) draft.value = shown()
  else emit('commit', number)
}
function leave(direction: 'down' | 'next' | 'previous' | 'stay', save: boolean) {
  if (save) commit()
  else draft.value = shown()
  done = true
  emit('leave', direction)
}
function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Enter' && !(props.multiline && event.shiftKey)) leave('down', true)
  else if (event.key === 'Escape') {
    // In a form, Escape closes the form: what was typed is kept.
    if (!props.autofocus) { commit(); return }
    leave('stay', false)
  }
  else if (event.key === 'Tab' && props.autofocus) leave(event.shiftKey ? 'previous' : 'next', true)
  else return
  event.preventDefault()
  event.stopPropagation()
}
// Also when the view closes under the field: what was typed is never dropped.
onBeforeUnmount(() => { if (!done && focused) commit() })
function onBlur() {
  focused = false
  if (done) return
  commit()
  emit('leave', 'stay')
}
</script>

<template>
  <component
    :is="multiline ? 'textarea' : 'input'" ref="input" :value="draft" :aria-label="label" :rows="multiline ? Math.min(8, draft.split('\n').length) : undefined"
    :type="multiline ? undefined : field.type === 'date' ? 'date' : 'text'" :inputmode="numeric ? 'decimal' : field.type === 'url' ? 'url' : undefined" :maxlength="field.type === 'text' ? LIMITS.text : LIMITS.url"
    class="w-full resize-none bg-transparent outline-none" :class="{ 'text-right': numeric && autofocus }"
    @input="draft = ($event.target as HTMLInputElement).value" @focus="focused = true; done = false" @blur="onBlur" @keydown="onKeydown"
  />
</template>

<script setup lang="ts">
import { type CellValue, type Field, type FieldOption, isFileField, type Row, summarize, type View } from '@folio/db/model'
import type { DropdownMenuItem } from '@nuxt/ui'

const props = defineProps<{ db: DatabaseHandle, view: View, fields: Field[], rows: Row[], editable: boolean }>()
const emit = defineEmits<{ open: [rowId: string], add: [], removeField: [field: Field] }>()
const { t } = useI18n()
const { number } = useValueFormat()
const toast = useToast()
const PAGE = 100
const limit = ref(PAGE)
const visible = computed(() => props.rows.slice(0, limit.value))
const root = useTemplateRef<HTMLElement>('root')
const menuOf = ref<string>()
const adding = ref(false)

/** The one cell that Tab reaches, and the one being edited. */
const active = ref<{ row: string, field: string } | null>(null)
const editing = ref<{ row: string, field: string, initial?: string } | null>(null)
const isActive = (row: string, field: string) => (active.value ? active.value.row === row && active.value.field === field : row === visible.value[0]?.id && field === props.fields[0]?.id)
const isEditing = (row: string, field: string) => editing.value?.row === row && editing.value.field === field
const isTyped = (field: Field) => ['text', 'number', 'currency', 'date', 'url'].includes(field.type)
const isNumeric = (field: Field) => field.type === 'number' || field.type === 'currency'

async function focus(row: string, field: string) {
  active.value = { row, field }
  await nextTick()
  const cell = root.value?.querySelector<HTMLElement>(`[data-row="${row}"][data-field="${field}"]`)
  cell?.focus({ preventScroll: true })
  cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function edit(row: string, field: Field, initial?: string) {
  active.value = { row, field: field.id }
  if (!props.editable || field.type === 'lookup') return
  if (field.type === 'checkbox') { toggle(row, field); return }
  editing.value = { row, field: field.id, initial }
}
const value = (row: string, field: Field) => props.rows.find(item => item.id === row)?.values[field.id]
const toggle = (row: string, field: Field) => props.db.setValue(row, field.id, value(row, field) !== true)
function step(row: string, field: string, dx: number, dy: number, wrap = false) {
  let x = props.fields.findIndex(item => item.id === field) + dx
  let y = visible.value.findIndex(item => item.id === row) + dy
  if (wrap && x < 0) { x = props.fields.length - 1; y-- }
  if (wrap && x >= props.fields.length) { x = 0; y++ }
  const [nextRow, nextField] = [visible.value[y], props.fields[x]]
  if (nextRow && nextField) focus(nextRow.id, nextField.id)
  else focus(row, field)
}
function leave(row: string, field: string, direction: 'down' | 'next' | 'previous' | 'stay') {
  if (!isEditing(row, field)) return
  editing.value = null
  if (direction === 'down') step(row, field, 0, 1)
  else if (direction === 'next') step(row, field, 1, 0, true)
  else if (direction === 'previous') step(row, field, -1, 0, true)
  else if (document.activeElement === document.body || root.value?.contains(document.activeElement)) focus(row, field)
}
function closePicker(row: string, field: string) {
  if (!isEditing(row, field)) return
  editing.value = null
  focus(row, field)
}
function onKeydown(event: KeyboardEvent, row: string, field: Field) {
  if (event.target !== event.currentTarget || event.isComposing) return
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey
  if (move && plain) step(row, field.id, move[0]!, move[1]!)
  else if (event.key === 'Enter' || event.key === 'F2') edit(row, field)
  else if (event.key === ' ' && field.type === 'checkbox') { if (props.editable) toggle(row, field) }
  else if ((event.key === 'Delete' || event.key === 'Backspace') && props.editable) props.db.setValue(row, field.id, null)
  else if (event.key.length === 1 && plain && isTyped(field) && field.type !== 'date' && props.editable) edit(row, field, event.key)
  else return
  event.preventDefault()
}

const setOptions = (field: Field, options: FieldOption[], removed: string[]) => props.db.putField({ ...field, options }, undefined, removed)
const commit = (row: string, field: Field, next: CellValue | null, related?: Parameters<DatabaseHandle['setValue']>[3]) => props.db.setValue(row, field.id, next, related)

function rowItems(row: Row): DropdownMenuItem[][] {
  const index = props.rows.findIndex(item => item.id === row.id)
  // Positions mean nothing while a sort decides of the order.
  const free = !props.view.sorts.length
  const above = props.rows[index - 2]?.id ?? null
  return [
    [
      { label: t('database.row.open'), icon: 'i-lucide-maximize-2', onSelect: () => emit('open', row.id) },
      ...(free ? [{ label: t('database.row.insertBelow'), icon: 'i-lucide-plus', onSelect: () => { const id = props.db.addRow({}, row.id); if (id) setTimeout(() => focus(id, props.fields[0]!.id), 50) } }] : []),
      { label: t('editor.block.duplicate'), icon: 'i-lucide-copy', onSelect: () => { props.db.addRow(row.values, row.id) } },
      ...(free && index > 0 ? [{ label: t('database.row.up'), icon: 'i-lucide-arrow-up', onSelect: () => props.db.moveRow(row.id, above) }] : []),
      ...(free && index < props.rows.length - 1 ? [{ label: t('database.row.down'), icon: 'i-lucide-arrow-down', onSelect: () => props.db.moveRow(row.id, props.rows[index + 1]!.id) }] : []),
    ],
    [{ label: t('editor.block.delete'), icon: 'i-lucide-trash-2', color: 'error', onSelect: () => removeRow(row) }],
  ]
}
function removeRow(row: Row) {
  const all = props.db.data.value?.rows ?? []
  const before = all[all.findIndex(item => item.id === row.id) - 1]?.id ?? null
  props.db.removeRow(row.id)
  toast.add({ title: t('database.row.removed'), icon: 'i-lucide-trash-2', actions: [{ label: t('trash.undo'), color: 'neutral', variant: 'outline', onClick: () => { props.db.addRow(row.values, before, row.id) } }] })
}

// Column width: dragged locally, written once on release.
const DEFAULT_WIDTH = 170
const dragged = ref<{ field: string, width: number }>()
const widthOf = (field: Field, index: number) => (dragged.value?.field === field.id ? dragged.value.width : props.view.widths[field.id] ?? (index ? DEFAULT_WIDTH : 240))
const tableWidth = computed(() => props.fields.reduce((sum, field, index) => sum + widthOf(field, index), 44))
function startResize(event: PointerEvent, field: Field, index: number) {
  const handle = event.currentTarget as HTMLElement
  const from = widthOf(field, index)
  handle.setPointerCapture(event.pointerId)
  const onMove = (e: PointerEvent) => { dragged.value = { field: field.id, width: Math.round(Math.min(Math.max(from + e.clientX - event.clientX, 80), 800)) } }
  const stop = (e: PointerEvent) => {
    handle.removeEventListener('pointermove', onMove)
    handle.removeEventListener('pointerup', stop)
    handle.removeEventListener('pointercancel', stop)
    if (e.type === 'pointerup' && dragged.value) props.db.putView({ ...props.view, widths: { ...props.view.widths, [field.id]: dragged.value.width } })
    dragged.value = undefined
  }
  handle.addEventListener('pointermove', onMove)
  handle.addEventListener('pointerup', stop)
  handle.addEventListener('pointercancel', stop)
}
function resizeByKey(event: KeyboardEvent, field: Field, index: number) {
  const by = { ArrowLeft: -20, ArrowRight: 20 }[event.key]
  if (!by) return
  event.preventDefault()
  props.db.putView({ ...props.view, widths: { ...props.view.widths, [field.id]: Math.min(Math.max(widthOf(field, index) + by, 80), 800) } })
}

const hasSummary = computed(() => props.fields.some(field => props.view.summaries[field.id]))
function summaryText(field: Field): string {
  const summary = props.view.summaries[field.id]
  if (!summary) return ''
  const result = summarize(field, props.rows, summary)
  return result === null ? '—' : summary === 'count' ? String(result) : number(field, result)
}
defineExpose({ focusRow: (id: string) => {
  limit.value = Math.max(limit.value, props.rows.findIndex(row => row.id === id) + 1)
  return focus(id, props.fields[0]!.id)
} })
</script>

<template>
  <div ref="root" class="overflow-x-auto">
    <table role="grid" :aria-label="db.data.value?.title || t('database.untitled')" :aria-rowcount="rows.length + 1" class="database-table" :style="{ width: `max(100%, ${tableWidth}px)` }">
      <colgroup>
        <col v-for="(field, index) in fields" :key="field.id" :style="{ width: `${widthOf(field, index)}px` }"><col style="width: 44px">
      </colgroup>
      <thead>
        <tr>
          <th v-for="(field, index) in fields" :key="field.id" scope="col" :class="{ 'text-right': isNumeric(field) }">
            <UPopover :open="menuOf === field.id" :content="{ align: 'start' }" @update:open="value => menuOf = value ? field.id : undefined">
              <button type="button" :disabled="!editable" class="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded px-1 hover:bg-elevated disabled:cursor-default" :aria-label="t('database.field.menu', { name: field.name })">
                <UIcon :name="FIELD_ICONS[field.type]" class="size-3.5 shrink-0" /><span class="truncate">{{ field.name || t('database.field.unnamed') }}</span><span v-if="field.type === 'relation'" class="shrink-0 text-[11px]">{{ t('database.field.pageMark') }}</span>
              </button>
              <template #content>
                <DatabaseFieldMenu :db="db" :field="field" :view="view" @close="menuOf = undefined" @remove="emit('removeField', field)" />
              </template>
            </UPopover>
            <span
              v-if="editable" role="separator" tabindex="0" aria-orientation="vertical" :aria-label="t('database.field.resize', { name: field.name })" :aria-valuenow="widthOf(field, index)" aria-valuemin="80" aria-valuemax="800"
              class="database-resize" @pointerdown.prevent.stop="startResize($event, field, index)" @keydown.stop="resizeByKey($event, field, index)"
            />
          </th>
          <th scope="col">
            <UPopover v-if="editable" v-model:open="adding" :content="{ align: 'end' }">
              <button type="button" class="flex cursor-pointer rounded p-1 hover:bg-elevated" :aria-label="t('database.field.add')">
                <UIcon name="i-lucide-plus" class="size-4" />
              </button>
              <template #content>
                <DatabaseNewField :db="db" @close="adding = false" />
              </template>
            </UPopover>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in visible" :key="row.id" class="group/row">
          <td
            v-for="(field, index) in fields" :key="field.id" role="gridcell" :data-row="row.id" :data-field="field.id" :tabindex="isActive(row.id, field.id) && !isEditing(row.id, field.id) ? 0 : -1"
            :class="{ 'is-editing': isEditing(row.id, field.id), 'text-right': isNumeric(field), 'font-medium': !index }" :aria-label="field.name" :aria-readonly="!editable || field.type === 'lookup'"
            @click="edit(row.id, field)" @focus="active = { row: row.id, field: field.id }" @keydown="onKeydown($event, row.id, field)"
          >
            <DatabaseLookupValue v-if="field.type === 'lookup'" :field-id="field.id" :values="row.lookups?.[field.id]" compact />
            <DatabaseValueInput
              v-else-if="isEditing(row.id, field.id) && isTyped(field)" :field="field" :value="row.values[field.id]" :label="field.name" :initial="editing?.initial" autofocus
              :multiline="field.type === 'text' && field.multiline" @commit="next => commit(row.id, field, next)" @leave="direction => leave(row.id, field.id, direction)" @click.stop
            />
            <input v-else-if="field.type === 'checkbox'" type="checkbox" tabindex="-1" class="pointer-events-none size-4 accent-folio-500" :checked="row.values[field.id] === true" :aria-label="field.name">
            <UPopover v-else-if="isEditing(row.id, field.id)" :open="true" :content="{ align: 'start', onCloseAutoFocus: (event: Event) => event.preventDefault() }" @update:open="closePicker(row.id, field.id)">
              <div class="min-h-5">
                <DatabaseValue :field="field" :value="row.values[field.id]" compact />
              </div>
              <template #content>
                <DatabaseRelationPicker v-if="field.type === 'relation'" :field="field" :value="row.values[field.id]" @update="next => commit(row.id, field, next)" @close="closePicker(row.id, field.id)" />
                <DatabaseRowLinkPicker v-else-if="field.type === 'rowRelation'" :target="field.targetDatabaseId" :value="row.values[field.id]" @update="(next, rows) => commit(row.id, field, next, { rows })" @close="closePicker(row.id, field.id)" />
                <DatabaseFilePicker v-else-if="isFileField(field)" :field="field" :value="row.values[field.id]" :page-id="db.data.value!.pageId" @update="(next, files) => commit(row.id, field, next, { files })" @close="closePicker(row.id, field.id)" />
                <DatabaseOptionPicker v-else :field="field" :value="row.values[field.id]" :editable="editable" @update="next => commit(row.id, field, next)" @options="(options, removed) => setOptions(field, options, removed)" @close="closePicker(row.id, field.id)" />
              </template>
            </UPopover>
            <div v-else class="relative min-h-5">
              <DatabaseValue :field="field" :value="row.values[field.id]" compact />
              <button v-if="!index" type="button" class="database-open" :aria-label="t('database.row.openOf', { name: String(row.values[field.id] ?? t('page.untitled')) })" @click.stop="emit('open', row.id)">
                <UIcon name="i-lucide-maximize-2" class="size-3.5" />
              </button>
            </div>
          </td>
          <td>
            <UDropdownMenu v-if="editable" :items="rowItems(row)" :content="{ align: 'end' }">
              <button type="button" class="flex cursor-pointer rounded p-1 opacity-0 hover:bg-elevated focus-visible:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100" :aria-label="t('database.row.menu', { name: String(row.values[fields[0]!.id] ?? t('page.untitled')) })">
                <UIcon name="i-lucide-ellipsis" class="size-4" />
              </button>
            </UDropdownMenu>
          </td>
        </tr>
        <tr v-if="rows.length > limit">
          <td :colspan="fields.length + 1">
            <button type="button" class="cursor-pointer text-primary" @click="limit += PAGE">
              {{ t('database.more', { n: rows.length - limit }) }}
            </button>
          </td>
        </tr>
        <tr v-if="editable">
          <td :colspan="fields.length + 1">
            <button type="button" class="flex w-full cursor-pointer items-center gap-1.5 text-muted" @click="emit('add')">
              <UIcon name="i-lucide-plus" class="size-4" />{{ t('database.row.new') }}
            </button>
          </td>
        </tr>
      </tbody>
      <tfoot v-if="hasSummary">
        <tr>
          <td v-for="field in fields" :key="field.id" class="text-right" :data-summary="field.id">
            <template v-if="view.summaries[field.id]">
              <span class="mr-2 text-xs font-normal text-muted">{{ t(`database.summaries.${view.summaries[field.id]}`) }}</span><span class="font-semibold tabular-nums">{{ summaryText(field) }}</span>
            </template>
          </td>
          <td />
        </tr>
      </tfoot>
    </table>
  </div>
</template>

<script setup lang="ts">
import { type Field, newView, queryRows, type View } from '@folio/db/model'
import type { DropdownMenuItem } from '@nuxt/ui'

const props = defineProps<{ databaseId: string, team: string, editable: boolean, inline?: boolean, storageKey: string, openRow?: string }>()
const emit = defineEmits<{ renamed: [title: string], removed: [] }>()
const { t } = useI18n()
const db = useTeamDatabase(props.databaseId, props.team)
const linkedRows = computed(() => new Map(db.data.value?.linkedRows.map(row => [row.id, row])))
const lookupSources = computed(() => db.data.value?.lookupSources ?? {})
const { labels } = useValueFormat(() => db.data.value?.files, () => linkedRows.value, () => lookupSources.value)
provide(DATABASE_FILES, computed(() => db.data.value?.files ?? []))
provide(DATABASE_ROW_LINKS, linkedRows)
provide(DATABASE_LOOKUP_SOURCES, lookupSources)
onBeforeUnmount(() => db.release())

const data = db.data
const canEdit = computed(() => props.editable && !!data.value && !data.value.readOnly)
const fields = computed(() => data.value?.fields ?? [])

// The view shown is a personal choice, kept in the browser.
const viewKey = `folio:view:${props.storageKey}`
const viewId = ref(localStorage.getItem(viewKey))
const view = computed(() => data.value?.views.find(item => item.id === viewId.value) ?? data.value?.views[0])
function selectView(id: string) {
  viewId.value = id
  db.forgetAdded()
  try { localStorage.setItem(viewKey, id) }
  catch { /* storage unavailable */ }
}
const shownFields = computed(() => fields.value.filter(field => !view.value?.hidden.includes(field.id)))
const search = ref('')
const searching = ref(false)
const searchInput = useTemplateRef<{ inputRef: HTMLInputElement }>('searchInput')
async function openSearch() {
  searching.value = true
  await nextTick()
  searchInput.value?.inputRef?.focus()
}
const rows = computed(() => {
  if (!data.value || !view.value) return []
  const found = queryRows(fields.value, data.value.rows, { filter: view.value.filter, sorts: view.value.sorts, search: search.value }, labels.value)
  // A row just added stays in sight even when it does not fit the filter yet.
  const kept = data.value.rows.filter(row => db.isAdded(row.id) && !found.includes(row))
  return kept.length && !search.value ? [...found, ...kept] : found
})

const opened = ref<string | null>(null)
watch([() => props.openRow, () => !!data.value], ([row, loaded]) => { if (row && loaded) opened.value = row }, { immediate: true })
const table = useTemplateRef<{ focusRow: (id: string) => Promise<void> }>('table')
async function addRow() {
  if (!view.value) return
  search.value = ''
  const id = db.addRow(valuesFromFilter(fields.value, view.value.filter))
  if (!id) return
  await nextTick()
  if (view.value.type === 'list') opened.value = id
  else await table.value?.focusRow(id)
}

const title = ref('')
watch(() => data.value?.title, (value) => { title.value = value ?? '' }, { immediate: true })
function saveTitle() {
  const value = title.value.trim().slice(0, 300)
  if (!data.value || value === data.value.title) return
  db.rename({ title: value })
  emit('renamed', value)
}
onBeforeUnmount(saveTitle)

const renaming = ref<View | null>(null)
const viewName = ref('')
function addView(type: View['type']) {
  const created = newView(crypto.randomUUID(), t(`database.views.${type}`), type)
  db.putView(created)
  selectView(created.id)
}
const renameOpen = computed({ get: () => !!renaming.value, set: (value) => { if (!value) renaming.value = null } })
function saveViewName() {
  const name = viewName.value.trim()
  if (renaming.value && name) db.putView({ ...renaming.value, name })
  renaming.value = null
}
const newViewItems = computed<DropdownMenuItem[]>(() => (['table', 'list'] as const).map(type => ({ label: t(`database.views.${type}`), icon: VIEW_ICONS[type], onSelect: () => addView(type) })))
const viewItems = computed<DropdownMenuItem[][]>(() => (view.value ? [
  [
    { label: t('page.rename'), icon: 'i-lucide-pencil', onSelect: () => { viewName.value = view.value!.name; renaming.value = view.value! } },
    { label: t('editor.block.duplicate'), icon: 'i-lucide-copy', onSelect: () => { const copy = { ...view.value!, id: crypto.randomUUID() }; db.putView(copy); selectView(copy.id) } },
  ],
  ...((data.value?.views.length ?? 0) > 1 ? [[{ label: t('editor.block.delete'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => db.removeView(view.value!.id) }]] : []),
] : []))

const removing = ref<Field | null>(null)
const removeFieldOpen = computed({ get: () => !!removing.value, set: (value) => { if (!value) removing.value = null } })
const removeOpen = ref(false)
async function removeDatabase() {
  db.remove()
  emit('removed')
}
function exportCsv() {
  if (!data.value) return
  const csv = toCsv(fields.value, rows.value, labels.value)
  downloadBlob(`${safeName(data.value.title, t('database.untitled'))}.csv`, new Blob([csv], { type: 'text/csv' }))
}
const menu = computed<DropdownMenuItem[][]>(() => [
  [{ label: t('database.exportCsv'), icon: 'i-lucide-file-down', onSelect: exportCsv }],
  ...(canEdit.value ? [[{ label: t('database.remove'), icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => { removeOpen.value = true } }]] : []),
])
</script>

<template>
  <div class="database-view" :data-database="databaseId" :data-pending="db.pending.value > 0">
    <div v-if="db.error.value" class="flex items-center gap-2.5 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted">
      <UIcon name="i-lucide-table" class="size-5" />{{ t(db.error.value === 'missing' ? 'database.missing' : 'errors.network') }}
      <UButton v-if="db.error.value === 'network'" size="xs" color="neutral" variant="outline" @click="db.reload()">
        {{ t('common.retry') }}
      </UButton>
    </div>
    <USkeleton v-else-if="!data || !view" class="h-24 w-full" />
    <template v-else>
      <div class="mb-1 flex items-center gap-2" :class="inline ? '' : 'mb-3 gap-3.5'">
        <UPopover v-if="!inline && canEdit" :content="{ align: 'start' }">
          <button type="button" class="cursor-pointer rounded-xl" :aria-label="t('page.changeIcon')">
            <PageTile :icon="data.icon" :color="data.color" size="lg" />
          </button>
          <template #content>
            <IconPicker :icon="data.icon" :color="data.color" @update="patch => db.rename(patch)" />
          </template>
        </UPopover>
        <PageTile v-else-if="!inline" :icon="data.icon" :color="data.color" size="lg" />
        <div class="flex min-w-0 flex-1 flex-col">
          <input
            v-model="title" :readonly="!canEdit" maxlength="300" :placeholder="t('database.untitled')" :aria-label="t('database.titleLabel')" class="w-full min-w-0 bg-transparent font-bold outline-none placeholder:text-ink-400"
            :class="inline ? 'text-[17px]' : 'text-[30px] tracking-[-0.02em]'" @blur="saveTitle" @keydown.enter.prevent="($event.target as HTMLElement).blur()"
          >
          <span v-if="!inline" class="text-[13px] text-muted">{{ t('database.summary', { count: t('database.count', { n: data.rows.length }, data.rows.length) }) }}</span>
        </div>
        <span v-if="db.pending.value" role="status" class="text-xs text-muted">{{ t('sync.saving') }}</span>
        <NuxtLink v-if="inline" :to="`/t/${team}/d/${databaseId}`" class="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[13px] font-medium text-primary hover:bg-elevated">
          {{ t('database.fullPage') }}<UIcon name="i-lucide-arrow-up-right" class="size-3.5" />
        </NuxtLink>
        <UDropdownMenu :items="menu" :content="{ align: 'end' }">
          <UButton size="sm" icon="i-lucide-ellipsis" color="neutral" variant="ghost" :aria-label="t('database.options.menu')" />
        </UDropdownMenu>
      </div>
      <div v-if="data.readOnly" class="mb-2 rounded-lg bg-ruby-50 px-3 py-1.5 text-[13px] text-error">
        {{ t('database.readOnly') }}
      </div>
      <div class="mb-2 flex flex-wrap items-center gap-x-1 border-b border-default">
        <div role="tablist" :aria-label="t('database.views.label')" class="flex flex-wrap">
          <button
            v-for="item in data.views" :key="item.id" type="button" role="tab" :aria-selected="item.id === view.id" class="-mb-px mr-2 flex cursor-pointer items-center gap-1.5 border-b-2 border-transparent px-1 py-2 text-sm text-muted aria-selected:border-inverted aria-selected:font-semibold aria-selected:text-default"
            @click="selectView(item.id)"
          >
            <UIcon :name="VIEW_ICONS[item.type]" class="size-3.5" />{{ item.name || t(`database.views.${item.type}`) }}
          </button>
        </div>
        <template v-if="canEdit">
          <UDropdownMenu :items="viewItems">
            <UButton size="xs" icon="i-lucide-chevron-down" color="neutral" variant="ghost" :aria-label="t('database.views.menu', { name: view.name })" />
          </UDropdownMenu>
          <UDropdownMenu :items="newViewItems">
            <UButton size="xs" icon="i-lucide-plus" color="neutral" variant="ghost">
              {{ t('database.views.add') }}
            </UButton>
          </UDropdownMenu>
        </template>
        <div class="ml-auto flex items-center gap-0.5 py-1">
          <template v-if="canEdit">
            <UPopover :content="{ align: 'end' }">
              <UButton size="xs" :color="view.filter.conditions.length ? 'primary' : 'neutral'" variant="ghost" icon="i-lucide-list-filter">
                {{ view.filter.conditions.length ? t('database.filter.active', { n: view.filter.conditions.length }) : t('database.filter.label') }}
              </UButton>
              <template #content>
                <DatabaseFilterPanel :db="db" :view="view" :fields="fields" />
              </template>
            </UPopover>
            <UPopover :content="{ align: 'end' }">
              <UButton size="xs" :color="view.sorts.length ? 'primary' : 'neutral'" variant="ghost" icon="i-lucide-arrow-up-down">
                {{ view.sorts.length ? t('database.sort.active', { n: view.sorts.length }) : t('database.sort.label') }}
              </UButton>
              <template #content>
                <DatabaseSortPanel :db="db" :view="view" :fields="fields" />
              </template>
            </UPopover>
            <UPopover :content="{ align: 'end' }">
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-eye" :aria-label="t('database.field.visible')" :title="t('database.field.visible')" />
              <template #content>
                <DatabaseFieldsPanel :db="db" :view="view" :fields="fields" />
              </template>
            </UPopover>
          </template>
          <UInput
            v-if="searching" ref="searchInput" v-model="search" size="xs" icon="i-lucide-search" class="w-40" :aria-label="t('database.search')" :placeholder="t('database.search')"
            @keydown.esc.stop="search = ''; searching = false" @blur="searching = !!search"
          />
          <UButton v-else size="xs" color="neutral" variant="ghost" icon="i-lucide-search" :aria-label="t('database.search')" @click="openSearch" />
          <UButton v-if="canEdit" size="sm" class="ml-1" @click="addRow">
            {{ t('database.new') }}
          </UButton>
        </div>
      </div>
      <DatabaseTable v-if="view.type === 'table'" ref="table" :db="db" :view="view" :fields="shownFields" :rows="rows" :editable="canEdit" @open="id => opened = id" @add="addRow" @remove-field="field => removing = field" />
      <DatabaseList v-else :fields="shownFields" :rows="rows" :editable="canEdit" @open="id => opened = id" @add="addRow" />
      <p v-if="!rows.length && (search || view.filter.conditions.length)" role="status" class="px-2 py-2 text-sm text-muted">
        {{ t('database.noMatch') }}
      </p>
      <DatabaseRowModal v-model="opened" :db="db" :editable="canEdit" />
      <ConfirmModal v-model:open="removeFieldOpen" :title="t('database.field.removeTitle', { name: removing?.name ?? '' })" :description="t('database.field.removeHelp')" :action="t('editor.block.delete')" @confirm="removing && db.removeField(removing.id)" />
      <ConfirmModal v-model:open="removeOpen" :title="t('database.removeTitle')" :description="t('database.removeHelp', { n: data.rows.length }, data.rows.length)" :action="t('editor.block.delete')" @confirm="removeDatabase" />
      <UModal v-model:open="renameOpen" :title="t('database.views.rename')">
        <template #body>
          <form class="flex gap-2" @submit.prevent="saveViewName">
            <UInput v-model="viewName" autofocus maxlength="100" class="flex-1" :aria-label="t('database.views.name')" /><UButton type="submit">
              {{ t('common.apply') }}
            </UButton>
          </form>
        </template>
      </UModal>
    </template>
  </div>
</template>

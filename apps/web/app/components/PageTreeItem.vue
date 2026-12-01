<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { PageNode } from '~/composables/usePages'
import type { DropZone } from '~/composables/usePageDrag'

const props = defineProps<{ node: PageNode, siblings: PageNode[], depth: number }>()
const emit = defineEmits<{ create: [parentId: string] }>()
const { t } = useI18n()
const route = useRoute()
const { slug, update, move, isInside } = usePages()
const { show } = useApiError()
const { trashPage } = usePageActions()
const { dragging, target } = usePageDrag()
const { isFavorite, toggle: toggleFavorite } = useFavorites()
const activeEditor = import.meta.client ? useActiveEditor() : shallowRef(null)
const { moveBlocks } = useBlockTransfer()

const active = computed(() => route.params.page === props.node.id)
const expanded = useState(`expanded:${props.node.id}`, () => false)
const label = computed(() => props.node.title || t('page.untitled'))

// Opening a page reveals it in the tree.
watch(() => route.params.page, (id) => {
  if (typeof id === 'string' && id !== props.node.id && isInside(id, props.node.id)) expanded.value = true
}, { immediate: true })

const renaming = ref(false)
const draft = ref('')
const pickerOpen = ref(false)
const moveOpen = ref(false)
function startRename() {
  draft.value = props.node.title
  renaming.value = true
}
async function commitRename() {
  if (!renaming.value) return
  renaming.value = false
  const title = draft.value.trim()
  if (title !== props.node.title) await update(props.node.id, { title }).catch(show)
}
function createChild() {
  expanded.value = true
  emit('create', props.node.id)
}

const items = computed<DropdownMenuItem[][]>(() => [
  [
    { label: t('page.newChild'), icon: 'i-lucide-plus', onSelect: createChild },
    { label: t('page.rename'), icon: 'i-lucide-pencil', onSelect: () => setTimeout(startRename, 50) },
    { label: t('page.changeIcon'), icon: 'i-lucide-palette', onSelect: () => setTimeout(() => { pickerOpen.value = true }, 50) },
    { label: t(isFavorite(props.node.id) ? 'favorites.remove' : 'favorites.add'), icon: 'i-lucide-star', onSelect: () => { toggleFavorite(props.node.id) } },
    { label: t('page.moveTo'), icon: 'i-lucide-arrow-right', onSelect: () => { moveOpen.value = true } },
  ],
  [{ label: t('page.trash'), icon: 'i-lucide-trash-2', color: 'error', onSelect: () => { trashPage(props.node.id) } }],
])

// Drag and drop
const row = useTemplateRef<HTMLElement>('row')
const zone = computed(() => (target.value?.id === props.node.id ? target.value.zone : null))
let hover: ReturnType<typeof setTimeout> | undefined
function onDragStart(event: DragEvent) {
  dragging.value = props.node.id
  event.dataTransfer!.effectAllowed = 'move'
  event.dataTransfer!.setData('text/plain', label.value)
}
/** A block of the open page, dragged here to be moved into this one. */
const draggedEditor = () => {
  const open = activeEditor.value
  return open && draggedBlocks(open.editor).length && open.pageId !== props.node.id ? open.editor : null
}
function onDragOver(event: DragEvent) {
  if (draggedEditor()) {
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'move'
    target.value = { id: props.node.id, zone: 'inside' }
    return
  }
  if (!dragging.value || isInside(props.node.id, dragging.value)) return
  event.preventDefault()
  let next: DropZone = dropZone(event, row.value!)
  // Below an expanded page, the visible slot is its first child.
  if (next === 'after' && expanded.value && props.node.children.length) next = 'inside'
  if (zone.value === next) return
  target.value = { id: props.node.id, zone: next }
  clearTimeout(hover)
  if (next === 'inside') hover = setTimeout(() => { expanded.value = true }, 600)
}
function onDragLeave() {
  clearTimeout(hover)
  if (target.value?.id === props.node.id) target.value = null
}
function onDragEnd() {
  clearTimeout(hover)
  dragging.value = null
  target.value = null
}
async function onDrop(event: DragEvent) {
  const editor = draggedEditor()
  if (editor) {
    event.preventDefault()
    const blocks = draggedBlocks(editor)
    editor.view.dragging = null
    onDragEnd()
    await moveBlocks(editor, blocks, props.node.id)
    return
  }
  const id = dragging.value
  const at = zone.value
  onDragEnd()
  if (!id || !at) return
  event.preventDefault()
  const destination = dropDestination(props.node, at, props.siblings, id)
  if (at === 'inside') expanded.value = true
  await move(id, destination.parentId, destination.index).catch(show)
}
</script>

<template>
  <li>
    <div
      ref="row" :draggable="!renaming" class="group relative flex items-center rounded-lg pr-1"
      :class="[active ? 'bg-accented font-semibold' : 'hover:bg-elevated', zone === 'inside' && 'bg-folio-50 outline-2 outline-folio-400']"
      :style="{ paddingLeft: `${4 + depth * 16}px` }" :data-page-id="node.id"
      @dragstart.stop="onDragStart" @dragover.stop="onDragOver" @dragleave="onDragLeave" @dragend="onDragEnd" @drop.stop="onDrop"
    >
      <span v-if="zone === 'before' || zone === 'after'" aria-hidden="true" class="pointer-events-none absolute inset-x-1 z-10 h-[3px] rounded bg-folio-400" :class="zone === 'before' ? '-top-0.5' : '-bottom-0.5'" />
      <button
        type="button" class="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-accented"
        :class="{ invisible: !node.children.length }" :aria-expanded="expanded" :aria-label="t(expanded ? 'nav.collapse' : 'nav.expand', { title: label })" @click="expanded = !expanded"
      >
        <UIcon name="i-lucide-chevron-right" class="size-3.5 transition-transform" :class="{ 'rotate-90': expanded }" />
      </button>
      <UPopover v-model:open="pickerOpen" :content="{ align: 'start', side: 'right' }">
        <button type="button" class="ml-1 flex shrink-0 cursor-pointer" :aria-label="t('page.changeIconOf', { title: label })" @click="pickerOpen = true">
          <PageTile :icon="node.icon" :color="node.color" />
        </button>
        <template #content>
          <IconPicker :icon="node.icon" :color="node.color" @update="patch => update(node.id, patch).catch(show)" />
        </template>
      </UPopover>
      <input
        v-if="renaming" :ref="el => (el as HTMLInputElement | null)?.focus()" v-model="draft" maxlength="300" :aria-label="t('page.rename')"
        class="ml-2 min-w-0 flex-1 rounded bg-default px-1 py-1 outline-2 outline-folio-400" @keydown.enter.prevent="commitRename" @keydown.esc.prevent="renaming = false" @blur="commitRename"
      >
      <NuxtLink
        v-else :to="`/t/${slug}/p/${node.id}`" draggable="false" class="ml-2 min-w-0 flex-1 truncate py-1.5" :aria-current="active ? 'page' : undefined"
        @dblclick.prevent="startRename" @keydown.f2.prevent="startRename"
      >
        {{ label }}
      </NuxtLink>
      <div v-if="!renaming" class="hidden group-focus-within:flex group-hover:flex has-data-[state=open]:flex pointer-coarse:flex">
        <UDropdownMenu :items="items" :content="{ align: 'start' }">
          <UButton size="xs" icon="i-lucide-ellipsis" color="neutral" variant="ghost" :aria-label="t('page.optionsOf', { title: label })" />
        </UDropdownMenu>
        <UButton size="xs" icon="i-lucide-plus" color="neutral" variant="ghost" :aria-label="t('page.newChildOf', { title: label })" @click="createChild" />
      </div>
    </div>
    <PageTree v-if="expanded && node.children.length" :nodes="node.children" :depth="depth + 1" @create="id => emit('create', id)" />
    <MovePageModal v-if="moveOpen" v-model:open="moveOpen" :page-id="node.id" />
  </li>
</template>

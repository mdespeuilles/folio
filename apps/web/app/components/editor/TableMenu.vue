<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { CellSelection } from '@tiptap/pm/tables'
import type { Editor } from '@tiptap/vue-3'
import { BubbleMenu } from '@tiptap/vue-3/menus'

const props = defineProps<{ editor: Editor }>()
const { t } = useI18n()

const shouldShow = ({ editor }: { editor: { isEditable: boolean, isActive: (name: string) => boolean, state: Editor['state'] } }) =>
  editor.isEditable && editor.isActive('table') && (editor.state.selection.empty || editor.state.selection instanceof CellSelection)

/** The menu stays above the table, wherever the cursor is in it. */
function tableElement() {
  const { view, state } = props.editor
  const { $from } = state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name !== 'table') continue
    const dom = view.nodeDOM($from.before(depth))
    return dom instanceof HTMLElement ? dom : null
  }
  return null
}
const run = (command: 'addRowBefore' | 'addRowAfter' | 'deleteRow' | 'addColumnBefore' | 'addColumnAfter' | 'deleteColumn' | 'toggleHeaderRow' | 'toggleHeaderColumn' | 'deleteTable') => ({
  label: t(`editor.table.${command}`), onSelect: () => { props.editor.chain().focus()[command]().run() },
})
/** The menu belongs to the cell that holds the cursor: give it the focus back. */
const backToText = (event: Event) => {
  event.preventDefault()
  props.editor.view.focus()
}
const menus = computed<{ id: string, icon: string, items: DropdownMenuItem[] }[]>(() => [
  { id: 'row', icon: 'i-lucide-rows-3', items: [run('addRowBefore'), run('addRowAfter'), run('toggleHeaderRow'), run('deleteRow')] },
  { id: 'column', icon: 'i-lucide-columns-3', items: [run('addColumnBefore'), run('addColumnAfter'), run('toggleHeaderColumn'), run('deleteColumn')] },
])
</script>

<template>
  <BubbleMenu
    :editor="editor" plugin-key="tableMenu" :should-show="shouldShow" :options="{ placement: 'top-start', offset: 6 }"
    :get-referenced-virtual-element="tableElement" class="z-30"
  >
    <div role="toolbar" :aria-label="t('editor.table.label')" class="flex items-center gap-0.5 rounded-[10px] border border-default bg-default p-1 text-[13px] shadow-[0_10px_28px_rgba(20,20,40,0.14)]">
      <UDropdownMenu v-for="menu in menus" :key="menu.id" :items="menu.items" :modal="false" :content="{ onCloseAutoFocus: backToText }">
        <button type="button" class="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 hover:bg-elevated" @mousedown.prevent>
          <UIcon :name="menu.icon" class="size-4" />{{ t(`editor.table.${menu.id}`) }}<UIcon name="i-lucide-chevron-down" class="size-3 text-muted" />
        </button>
      </UDropdownMenu>
      <button type="button" class="flex cursor-pointer rounded-md p-1.5 text-error hover:bg-elevated" :aria-label="t('editor.table.deleteTable')" :title="t('editor.table.deleteTable')" @mousedown.prevent @click="editor.chain().focus().deleteTable().run()">
        <UIcon name="i-lucide-trash-2" class="size-4" />
      </button>
    </div>
  </BubbleMenu>
</template>

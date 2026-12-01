<script setup lang="ts">
import { PageTile, UIcon } from '#components'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from '#imports'
import { useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const context = useEditorContext()
const input = useTemplateRef<HTMLInputElement>('input')
const query = ref('')
const active = ref(0)
const pageId = computed(() => props.node.attrs.pageId as string | null)
const page = computed(() => (pageId.value ? context.page(pageId.value) : undefined))
const isChild = computed(() => page.value?.parentId === context.currentPageId)
const results = computed(() => context.searchPages(query.value).filter(item => item.id !== context.currentPageId).slice(0, 7))
watch(query, () => { active.value = 0 })

function choose(id: string | undefined) {
  const found = id ? context.page(id) : undefined
  if (!found) return
  props.updateAttributes({ pageId: found.id, label: found.title || null })
  const pos = props.getPos()
  if (typeof pos === 'number') props.editor.chain().focus(pos + props.node.nodeSize).run()
}
function onKeydown(event: KeyboardEvent) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (step && results.value.length) active.value = (active.value + step + results.value.length) % results.value.length
  else if (event.key === 'Enter') choose(results.value[active.value]?.id)
  else if (event.key === 'Escape') props.editor.commands.focus()
  else return
  event.preventDefault()
}
watch(() => props.selected, async (selected) => {
  if (!selected || pageId.value || !props.editor.isEditable) return
  await nextTick()
  input.value?.focus()
}, { immediate: true })
</script>

<template>
  <NodeViewWrapper>
    <div contenteditable="false" data-drag-handle>
      <a
        v-if="page" :href="context.pageHref(page.id)" class="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 font-medium text-default!"
        :class="isChild ? 'hover:bg-muted' : 'bg-muted no-underline! hover:bg-elevated'" :style="isChild ? { textDecorationColor: '#CED3E6' } : undefined"
        @click.exact.prevent="context.openPage(page.id)"
      >
        <PageTile :icon="page.icon" :color="page.color" /><span class="min-w-0 truncate">{{ page.title || t('page.untitled') }}</span>
        <UIcon v-if="!isChild" name="i-lucide-arrow-up-right" class="ml-auto size-3.5 shrink-0 text-muted" />
      </a>
      <div v-else-if="pageId" class="flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1.5 text-muted">
        <UIcon name="i-lucide-file-x" class="size-5" /><span class="min-w-0 truncate">{{ node.attrs.label ? t('editor.pageLink.missingNamed', { title: node.attrs.label }) : t('editor.pageLink.missing') }}</span>
      </div>
      <div v-else class="rounded-[10px] bg-(--bg-orange) p-2.5">
        <input
          ref="input" v-model="query" type="text" role="combobox" aria-expanded="true" :aria-controls="`pages-${node.attrs.id}`" :disabled="!editor.isEditable" :aria-label="t('editor.pageLink.search')" :placeholder="t('editor.pageLink.search')"
          class="w-full rounded-md border border-default bg-default px-2.5 py-1.5 text-[13.5px] outline-folio-400" @keydown.stop="onKeydown"
        >
        <ul :id="`pages-${node.attrs.id}`" role="listbox" :aria-label="t('editor.pageLink.search')" class="mt-1.5 list-none! p-0! text-[14px]">
          <li
            v-for="(item, index) in results" :key="item.id" role="option" :aria-selected="index === active" class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1! aria-selected:bg-default"
            @mousemove="active = index" @mousedown.prevent @click="choose(item.id)"
          >
            <PageTile :icon="item.icon" :color="item.color" /><span class="truncate">{{ item.title || t('page.untitled') }}</span>
          </li>
          <li v-if="!results.length" class="px-2 text-muted">
            {{ t('search.empty') }}
          </li>
        </ul>
      </div>
    </div>
  </NodeViewWrapper>
</template>

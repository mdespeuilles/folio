<script setup lang="ts">
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from '#imports'
import { revealBlock } from '../folding.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const headings = ref<{ id: string, level: number, text: string }[]>([])

function refresh() {
  const found: typeof headings.value = []
  props.editor.state.doc.descendants((node) => {
    if (node.type.name === 'heading' && node.attrs.id) {
      const text = node.textBetween(0, node.content.size, '', leaf => leaf.attrs.label ?? '').trim()
      if (text) found.push({ id: node.attrs.id, level: node.attrs.level, text })
    }
    return !node.isTextblock
  })
  const shift = Math.min(3, ...found.map(heading => heading.level))
  headings.value = found.map(heading => ({ ...heading, level: heading.level - shift }))
}
onMounted(() => { refresh(); props.editor.on('update', refresh) })
onBeforeUnmount(() => props.editor.off('update', refresh))

const goTo = (id: string) => {
  revealBlock(props.editor, id)
  props.editor.view.dom.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
</script>

<template>
  <NodeViewWrapper>
    <nav contenteditable="false" data-drag-handle :aria-label="t('editor.blocks.tableOfContents.label')" class="flex flex-col gap-1 py-1 text-[14px]">
      <a
        v-for="heading in headings" :key="heading.id" :href="`#${heading.id}`" class="truncate no-underline! hover:underline!" :style="{ paddingLeft: `${heading.level * 16}px` }"
        @click.exact.prevent="goTo(heading.id)"
      >{{ heading.text }}</a>
      <span v-if="!headings.length" class="text-muted">{{ t('editor.toc.empty') }}</span>
    </nav>
  </NodeViewWrapper>
</template>

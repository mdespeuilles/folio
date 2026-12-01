<script setup lang="ts">
import { UButton } from '#components'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from '#imports'
import { stripMathDelimiters } from '../extensions/equation.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const editing = ref(false)
const draft = ref('')
const input = useTemplateRef<HTMLTextAreaElement>('input')
const latex = computed(() => props.node.attrs.latex as string)
// `trust: false` (default) keeps \href and \includegraphics inert.
const html = computed(() => katex.renderToString(stripMathDelimiters(editing.value ? draft.value : latex.value), { displayMode: true, throwOnError: false }))

async function edit() {
  if (!props.editor.isEditable || editing.value) return
  draft.value = latex.value
  editing.value = true
  await nextTick()
  input.value?.focus()
}
function save() {
  if (!editing.value) return
  editing.value = false
  const source = stripMathDelimiters(draft.value)
  if (source !== latex.value) props.updateAttributes({ latex: source })
}
function close() {
  save()
  const pos = props.getPos()
  if (typeof pos === 'number') props.editor.chain().focus(pos + props.node.nodeSize).run()
}
// A new, empty equation opens its editor only for the person who inserted it.
watch(() => props.selected, (selected) => {
  if (selected && !latex.value) edit()
}, { immediate: true })
</script>

<template>
  <NodeViewWrapper class="my-1.5">
    <div contenteditable="false" class="rounded-lg border border-transparent px-3 py-2" :class="editing ? 'border-default!' : 'hover:bg-muted'">
      <div
        role="button" tabindex="0" class="cursor-pointer overflow-x-auto text-center" :aria-label="t('editor.equation.edit')"
        @click="edit" @keydown.enter.prevent="edit"
      >
        <!-- eslint-disable-next-line vue/no-v-html -- KaTeX output, escaped by the library -->
        <div v-if="editing ? draft : latex" v-html="html" />
        <span v-else class="text-muted">{{ t('editor.equation.empty') }}</span>
      </div>
      <div v-if="editing" class="mt-2 flex items-end gap-2">
        <textarea
          ref="input" v-model="draft" rows="2" :aria-label="t('editor.equation.source')" placeholder="\text{TJM} \times j"
          class="flex-1 resize-y rounded-md border border-default bg-muted p-2 font-mono text-[12.5px] outline-folio-400"
          @keydown.stop @keydown.enter.exact.prevent="close" @keydown.esc.prevent="close" @blur="save"
        />
        <UButton size="sm" @mousedown.prevent @click="close">
          {{ t('common.done') }}
        </UButton>
      </div>
    </div>
  </NodeViewWrapper>
</template>

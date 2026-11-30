<script setup lang="ts">
import { UIcon } from '#components'
import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, ref } from 'vue'
import { useI18n } from '#imports'
import { CODE_LANGUAGES } from '../extensions/code.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const copied = ref(false)
const language = computed({
  get: () => (props.node.attrs.language as string | null) ?? '',
  set: value => props.updateAttributes({ language: value || null }),
})
const languages = computed(() => (language.value && !CODE_LANGUAGES.includes(language.value) ? [language.value, ...CODE_LANGUAGES] : CODE_LANGUAGES))

async function copy() {
  await navigator.clipboard.writeText(props.node.textContent)
  copied.value = true
  setTimeout(() => { copied.value = false }, 1500)
}
</script>

<template>
  <NodeViewWrapper class="folio-code">
    <div contenteditable="false" class="flex items-center justify-between border-b border-[#2D3242] px-3 py-2 text-xs text-[#B5BBD3]">
      <select v-model="language" :disabled="!editor.isEditable" :aria-label="t('editor.code.language')" class="cursor-pointer rounded bg-transparent [&>option]:bg-[#1E2230]">
        <option value="">
          {{ t('editor.code.auto') }}
        </option>
        <option v-for="name in languages" :key="name" :value="name">
          {{ name }}
        </option>
      </select>
      <button type="button" class="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-white/10" @click="copy">
        <UIcon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" class="size-3.5" />{{ t(copied ? 'editor.code.copied' : 'editor.code.copy') }}
      </button>
    </div>
    <pre spellcheck="false"><NodeViewContent as="code" /></pre>
  </NodeViewWrapper>
</template>

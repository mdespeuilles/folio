<script setup lang="ts">
import { UButton, UIcon } from '#components'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from '#imports'
import { parseHttpUrl } from '../embed.ts'
import { useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const context = useEditorContext()
const input = useTemplateRef<HTMLInputElement>('input')
const draft = ref('')
const invalid = ref(false)
const loading = ref(false)
const attrs = computed(() => props.node.attrs as { url: string | null, title: string | null, description: string | null })
// Checked again here: the address may come from another tab or an import.
const url = computed(() => parseHttpUrl(attrs.value.url))

async function load(address: URL) {
  loading.value = true
  const preview = await context.unfurl(address.href)
  loading.value = false
  if (preview) props.updateAttributes({ title: preview.title || null, description: preview.description || null })
}
function submit() {
  const value = draft.value.trim()
  const address = parseHttpUrl(/^[a-z]+:/i.test(value) ? value : `https://${value}`)
  invalid.value = !address
  if (!address) return
  props.updateAttributes({ url: address.href })
  load(address)
}
watch(() => props.selected, async (selected) => {
  if (!selected || url.value || !props.editor.isEditable) return
  await nextTick()
  input.value?.focus()
}, { immediate: true })
</script>

<template>
  <NodeViewWrapper class="my-1.5">
    <div contenteditable="false" data-drag-handle>
      <a v-if="url" :href="url.href" target="_blank" rel="noopener noreferrer nofollow" class="flex overflow-hidden rounded-[10px] border border-default bg-default text-default! no-underline! hover:bg-muted">
        <span class="flex min-w-0 flex-1 flex-col gap-1 px-3.5 py-3 text-[15px] leading-snug">
          <span class="truncate font-semibold">{{ attrs.title || url.href }}</span>
          <span v-if="loading" role="status" class="text-[13px] text-muted">{{ t('editor.bookmark.loading') }}</span>
          <span v-else-if="attrs.description" class="line-clamp-2 text-[13px] text-muted">{{ attrs.description }}</span>
          <span class="truncate text-[12.5px] text-primary">{{ url.hostname.replace(/^www\./, '') }}</span>
        </span>
        <span aria-hidden="true" class="flex w-24 shrink-0 items-center justify-center bg-(--bg-teal) text-(--text-teal)"><UIcon name="i-lucide-globe" class="size-6" /></span>
      </a>
      <form v-else class="flex flex-wrap items-center gap-2 rounded-[10px] bg-(--bg-teal) p-2.5" @submit.prevent="submit">
        <UIcon name="i-lucide-bookmark" class="ml-1 size-5 text-(--text-teal)" />
        <input
          ref="input" v-model="draft" type="text" inputmode="url" :disabled="!editor.isEditable" :aria-label="t('editor.bookmark.address')" :placeholder="t('editor.bookmark.placeholder')" :aria-invalid="invalid"
          class="min-w-0 flex-1 rounded-md border border-default bg-default px-2.5 py-1.5 text-[13.5px] outline-folio-400" @keydown.stop
        >
        <UButton type="submit" size="sm" :disabled="!editor.isEditable">
          {{ t('common.apply') }}
        </UButton>
        <span v-if="invalid" role="alert" class="w-full px-1 text-[13px] text-error">{{ t('editor.bookmark.invalid') }}</span>
      </form>
    </div>
  </NodeViewWrapper>
</template>

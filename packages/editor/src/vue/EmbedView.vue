<script setup lang="ts">
import { UButton, UIcon } from '#components'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from '#imports'
import { embedTarget, isVideoUrl, parseHttpUrl } from '../embed.ts'
import { useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const context = useEditorContext()
const field = useTemplateRef<HTMLInputElement>('field')
const input = useTemplateRef<HTMLInputElement>('input')
const draft = ref('')
const problem = ref<'invalid' | 'unsupported' | 'failed'>()
const attrs = computed(() => props.node.attrs as { id: string | null, url: string | null, fileId: string | null, name: string | null })
const file = computed(() => (attrs.value.id ? context.uploads.get(attrs.value.id) : undefined))
const percent = computed(() => Math.round((context.progress.get(attrs.value.id ?? '') ?? 0) * 100))
const target = computed(() => embedTarget(attrs.value.url))
const video = computed(() => (attrs.value.fileId ? context.fileUrl(attrs.value.fileId) : isVideoUrl(attrs.value.url) ? attrs.value.url! : undefined))
const link = computed(() => parseHttpUrl(attrs.value.url))

const address = () => {
  const value = draft.value.trim()
  return parseHttpUrl(/^[a-z]+:/i.test(value) ? value : `https://${value}`)
}
function submit() {
  const url = address()
  problem.value = !url ? 'invalid' : embedTarget(url.href) || isVideoUrl(url.href) ? undefined : 'unsupported'
  if (url && !problem.value) props.updateAttributes({ url: url.href })
}
async function toBookmark() {
  const url = address()
  const pos = props.getPos()
  if (!url || typeof pos !== 'number') return
  const preview = context.unfurl(url.href)
  props.editor.commands.insertContentAt({ from: pos, to: pos + props.node.nodeSize }, { type: 'bookmark', attrs: { id: attrs.value.id, url: url.href } })
  const found = await preview
  if (!found || props.editor.isDestroyed) return
  props.editor.state.doc.descendants((node, at) => {
    if (node.type.name !== 'bookmark' || node.attrs.id !== attrs.value.id) return true
    props.editor.view.dispatch(props.editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, title: found.title || null, description: found.description || null }))
    return false
  })
}
async function upload(picked: File | undefined) {
  const id = attrs.value.id
  if (!picked || !id) return
  problem.value = undefined
  if (!await context.uploadFile(id, picked)) problem.value = 'failed'
}
watch(() => props.selected, async (selected) => {
  if (!selected || attrs.value.url || attrs.value.fileId || file.value || !props.editor.isEditable) return
  await nextTick()
  field.value?.focus()
}, { immediate: true })
</script>

<template>
  <NodeViewWrapper class="my-1.5">
    <div contenteditable="false" data-drag-handle>
      <iframe
        v-if="target" :src="target.src" :title="target.provider" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-forms" allow="fullscreen; encrypted-media; picture-in-picture; clipboard-write"
        class="block max-h-[640px] w-full rounded-[10px] border-0 bg-ink-900" :style="{ aspectRatio: String(target.ratio) }"
      />
      <!-- eslint-disable-next-line vuejs-accessibility/media-has-caption -->
      <video v-else-if="video" :src="video" controls preload="metadata" class="block max-h-[640px] w-full rounded-[10px] bg-ink-900" :aria-label="attrs.name ?? t('editor.embed.video')" />
      <div v-else-if="file" role="status" class="flex h-[150px] items-center justify-center rounded-[10px] bg-ink-900 text-[13px] text-white">
        {{ t('editor.file.progress', { percent }) }}
      </div>
      <a v-else-if="link" :href="link.href" target="_blank" rel="noopener noreferrer nofollow" class="block truncate rounded-[10px] border border-default p-3 text-[14px]">{{ link.href }}</a>
      <form v-else class="flex flex-wrap items-center gap-2 rounded-[10px] bg-(--bg-red) p-2.5" @submit.prevent="submit">
        <UIcon name="i-lucide-play" class="ml-1 size-5 text-(--text-red)" />
        <input
          ref="field" v-model="draft" type="text" inputmode="url" :disabled="!editor.isEditable" :aria-label="t('editor.embed.address')" :placeholder="t('editor.embed.placeholder')" :aria-invalid="!!problem"
          class="min-w-0 flex-1 rounded-md border border-default bg-default px-2.5 py-1.5 text-[13.5px] outline-folio-400" @keydown.stop
        >
        <UButton type="submit" size="sm" :disabled="!editor.isEditable">
          {{ t('common.apply') }}
        </UButton>
        <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-upload" :disabled="!editor.isEditable" @click="input?.click()">
          {{ t('editor.embed.upload') }}
        </UButton>
        <span v-if="problem" role="alert" class="flex w-full items-center gap-2 px-1 text-[13px] text-error">
          {{ t(problem === 'failed' ? 'editor.image.failed' : problem === 'invalid' ? 'editor.bookmark.invalid' : 'editor.embed.unsupported') }}
          <button v-if="problem === 'unsupported'" type="button" class="cursor-pointer font-medium text-primary" @click="toBookmark">{{ t('editor.embed.toBookmark') }}</button>
        </span>
      </form>
      <input ref="input" type="file" class="hidden" :accept="context.acceptedVideos" @change="event => upload((event.target as HTMLInputElement).files?.[0])">
    </div>
  </NodeViewWrapper>
</template>

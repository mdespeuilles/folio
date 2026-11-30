<script setup lang="ts">
import { UIcon } from '#components'
import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from '#imports'
import { useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const context = useEditorContext()
const input = useTemplateRef<HTMLInputElement>('input')
const over = ref(false)
const failed = ref(false)
const broken = ref(false)
const retry = ref(0)
const attrs = computed(() => props.node.attrs as { id: string | null, fileId: string | null, sourceUrl: string | null })
const file = computed(() => (attrs.value.id ? context.uploads.get(attrs.value.id) : undefined))
const preview = ref<string>()
watch(file, (value) => {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = value ? URL.createObjectURL(value) : undefined
}, { immediate: true })
onBeforeUnmount(() => { if (preview.value) URL.revokeObjectURL(preview.value) })

const src = computed(() => preview.value ?? (attrs.value.fileId ? `${context.fileUrl(attrs.value.fileId)}${retry.value ? `?r=${retry.value}` : ''}` : undefined))
watch(() => attrs.value.fileId, () => { broken.value = false })

async function upload(picked: File | undefined) {
  const id = attrs.value.id
  if (!picked || !id) return
  failed.value = false
  failed.value = !await context.uploadImage(id, picked)
}
function onDrop(event: DragEvent) {
  over.value = false
  upload([...event.dataTransfer?.files ?? []].find(f => f.type.startsWith('image/')))
}
</script>

<template>
  <NodeViewWrapper as="figure" class="folio-image" data-type="image">
    <div contenteditable="false" data-drag-handle>
      <div v-if="src && !broken" class="relative">
        <img :src="src" :alt="node.textContent || t('editor.image.alt')" draggable="false" @error="broken = true">
        <span v-if="file" role="status" class="absolute right-2 top-2 rounded-md bg-ink-900/80 px-2 py-1 text-xs text-white">{{ t('editor.image.uploading') }}</span>
      </div>
      <div v-else-if="broken" class="flex h-[150px] flex-col items-center justify-center gap-2 rounded-[10px] bg-muted text-[13px] text-muted">
        {{ t('editor.image.unavailable') }}
        <button type="button" class="cursor-pointer font-medium text-primary" @click="retry = Date.now(); broken = false">
          {{ t('common.retry') }}
        </button>
      </div>
      <button
        v-else type="button" :disabled="!editor.isEditable || !!file"
        class="flex min-h-[150px] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] bg-(--bg-pink) p-4 text-[13px] font-medium text-(--text-pink)"
        :class="{ 'outline-2 outline-folio-400': over }"
        @click="input?.click()" @dragover.prevent.stop="over = true" @dragleave="over = false" @drop.prevent.stop="onDrop"
      >
        <UIcon name="i-lucide-image-up" class="size-6" />
        <span>{{ t(failed ? 'editor.image.failed' : attrs.sourceUrl ? 'editor.image.external' : 'editor.image.pick') }}</span>
        <span v-if="attrs.sourceUrl && !attrs.sourceUrl.startsWith('data:')" class="max-w-full truncate font-normal">{{ attrs.sourceUrl }}</span>
      </button>
      <input ref="input" type="file" class="hidden" :accept="context.acceptedImages" @change="event => upload((event.target as HTMLInputElement).files?.[0])">
    </div>
    <figcaption v-show="attrs.fileId || node.content.size" :class="{ 'is-empty': !node.content.size }" :data-placeholder="t('editor.image.caption')">
      <NodeViewContent />
    </figcaption>
  </NodeViewWrapper>
</template>

<script setup lang="ts">
import { UIcon } from '#components'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, ref, useTemplateRef } from 'vue'
import { useI18n } from '#imports'
import { useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t, n } = useI18n()
const context = useEditorContext()
const input = useTemplateRef<HTMLInputElement>('input')
const over = ref(false)
const failed = ref(false)
const attrs = computed(() => props.node.attrs as { id: string | null, fileId: string | null, name: string | null, size: number | null })
const file = computed(() => (attrs.value.id ? context.uploads.get(attrs.value.id) : undefined))
const percent = computed(() => Math.round((context.progress.get(attrs.value.id ?? '') ?? 0) * 100))
const name = computed(() => file.value?.name ?? attrs.value.name ?? t('editor.file.unnamed'))
const extension = computed(() => /\.([a-z0-9]{1,4})$/i.exec(name.value)?.[1]?.toUpperCase() ?? '')
const size = computed(() => {
  const bytes = file.value?.size ?? attrs.value.size
  if (!bytes) return ''
  const units = ['byte', 'kilobyte', 'megabyte'] as const
  const index = bytes < 1000 ? 0 : bytes < 1e6 ? 1 : 2
  return n(bytes / 1000 ** index, { style: 'unit', unit: units[index], unitDisplay: 'short', maximumFractionDigits: index === 2 ? 1 : 0 })
})

async function upload(picked: File | undefined) {
  const id = attrs.value.id
  if (!picked || !id) return
  failed.value = false
  failed.value = !await context.uploadFile(id, picked)
}
</script>

<template>
  <NodeViewWrapper class="my-1.5">
    <div contenteditable="false" data-drag-handle>
      <div v-if="attrs.fileId || file" class="flex items-center gap-3 rounded-[10px] border border-default bg-default p-3 text-[15px]">
        <span aria-hidden="true" class="flex h-12 w-10 shrink-0 items-end justify-center rounded-md bg-(--bg-blue) pb-1.5 text-[11px] font-bold text-(--text-blue)">
          <template v-if="extension">{{ extension }}</template><UIcon v-else name="i-lucide-file" class="mb-2 size-5" />
        </span>
        <span class="flex min-w-0 flex-1 flex-col leading-snug">
          <span class="truncate font-medium">{{ name }}</span>
          <span class="text-[12.5px] text-muted"><template v-if="file"><span role="status">{{ t('editor.file.progress', { percent }) }}</span></template><template v-else>{{ size }}</template></span>
        </span>
        <a
          v-if="attrs.fileId" :href="context.fileUrl(attrs.fileId, true)" :download="name" :aria-label="t('editor.file.download', { name })" :title="t('editor.file.downloadShort')"
          class="flex rounded-md p-1.5 text-default! hover:bg-elevated"
        >
          <UIcon name="i-lucide-download" class="size-[18px]" />
        </a>
      </div>
      <button
        v-else type="button" :disabled="!editor.isEditable"
        class="flex w-full cursor-pointer items-center gap-3 rounded-[10px] bg-(--bg-blue) p-3.5 text-left text-[13.5px] font-medium text-(--text-blue)" :class="{ 'outline-2 outline-folio-400': over }"
        @click="input?.click()" @dragover.prevent.stop="over = true" @dragleave="over = false" @drop.prevent.stop="event => { over = false; upload(event.dataTransfer?.files[0]) }"
      >
        <UIcon name="i-lucide-paperclip" class="size-5" />{{ t(failed ? 'editor.image.failed' : 'editor.file.pick') }}
      </button>
      <input ref="input" type="file" class="hidden" @change="event => upload((event.target as HTMLInputElement).files?.[0])">
    </div>
  </NodeViewWrapper>
</template>

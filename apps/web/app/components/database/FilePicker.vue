<script setup lang="ts">
import { type CellValue, type Field, LIMITS } from '@folio/db/model'
import type { FileInfo } from '~/composables/useTeamDatabase'

/** Files of a file or image field: added from the computer or by dropping them, removed one by one. */
const props = defineProps<{ field: Field, value: CellValue | undefined, pageId: string }>()
const emit = defineEmits<{ update: [value: string[] | null, files: FileInfo[]], close: [] }>()
const { t } = useI18n()
const { slug } = usePages()
const { show } = useApiError()
const known = inject(DATABASE_FILES, ref([]))
const ids = computed(() => (Array.isArray(props.value) ? props.value : []))
const files = computed(() => ids.value.map(id => known.value.find(file => file.id === id) ?? { id, filename: t('database.files.missing'), mime: '', size: 0 }))
const imageOnly = computed(() => props.field.type === 'image')
const full = computed(() => ids.value.length >= LIMITS.files)
const input = useTemplateRef<HTMLInputElement>('input')
const progress = ref<number | null>(null)
const over = ref(false)
const fileUrl = (id: string) => `/api/t/${slug.value}/files/${id}`

function remove(id: string) {
  const next = ids.value.filter(item => item !== id)
  emit('update', next.length ? next : null, [])
}
async function add(list: FileList | File[]) {
  const chosen = [...list].slice(0, LIMITS.files - ids.value.length)
  for (const [index, file] of chosen.entries()) {
    try {
      progress.value = index / chosen.length
      const mime = /^[a-z]+\/[\w.+-]+$/.test(file.type) && file.type.length <= 100 ? file.type : 'application/octet-stream'
      const id = await uploadPageFile(slug.value, props.pageId, file, { imageOnly: imageOnly.value, onProgress: ratio => progress.value = (index + ratio) / chosen.length })
      // Read again after each upload: another file may have been removed meanwhile.
      emit('update', [...ids.value, id], [{ id, filename: (file.name || 'file').slice(-255), mime, size: file.size }])
    }
    catch (error) { show(error) }
  }
  progress.value = null
}
function onDrop(event: DragEvent) {
  over.value = false
  if (event.dataTransfer?.files.length && !full.value && progress.value === null) add(event.dataTransfer.files)
}
</script>

<template>
  <div
    class="flex w-72 flex-col gap-1 p-2 text-sm" :class="{ 'bg-folio-50': over }"
    @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop" @keydown.esc="emit('close')"
  >
    <ul v-if="files.length" class="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
      <li v-for="file in files" :key="file.id" class="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-elevated">
        <img v-if="isImageType(file.mime)" :src="fileUrl(file.id)" alt="" class="size-8 shrink-0 rounded object-cover">
        <UIcon v-else name="i-lucide-paperclip" class="size-4 shrink-0 text-muted" />
        <a :href="fileUrl(file.id)" target="_blank" rel="noopener" class="min-w-0 flex-1 truncate hover:underline">{{ file.filename }}</a>
        <button type="button" class="flex shrink-0 cursor-pointer rounded p-1 text-muted hover:bg-accented" :aria-label="t('database.files.remove', { name: file.filename })" @click="remove(file.id)">
          <UIcon name="i-lucide-x" class="size-3.5" />
        </button>
      </li>
    </ul>
    <p v-else class="px-1.5 py-1 text-muted">
      {{ t(imageOnly ? 'database.files.dropImages' : 'database.files.drop') }}
    </p>
    <UProgress v-if="progress !== null" :model-value="Math.round(progress * 100)" size="xs" class="px-1.5 py-1" />
    <button v-else-if="!full" type="button" class="database-item" @click="input?.click()">
      <UIcon name="i-lucide-upload" class="size-4" />{{ t(imageOnly ? 'database.files.addImage' : 'database.files.add') }}
    </button>
    <p v-else class="px-1.5 py-1 text-xs text-muted">
      {{ t('database.files.full', { n: LIMITS.files }) }}
    </p>
    <input ref="input" type="file" multiple class="hidden" data-testid="database-file-input" :accept="imageOnly ? IMAGE_TYPES.join(',') : undefined" @change="add(($event.target as HTMLInputElement).files ?? []); ($event.target as HTMLInputElement).value = ''">
  </div>
</template>

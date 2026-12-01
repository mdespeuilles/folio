<script setup lang="ts">
const props = defineProps<{ src: string, position: number, editable: boolean, uploading: boolean }>()
const emit = defineEmits<{ change: [], remove: [], position: [value: number] }>()
const { t } = useI18n()
const image = useTemplateRef<HTMLImageElement>('image')
const broken = ref(false)
watch(() => props.src, () => { broken.value = false })

/** Vertical focus being chosen, null outside of the reposition mode. */
const draft = ref<number | null>(null)
const clamp = (value: number) => Math.min(Math.max(value, 0), 100)
async function startReposition() {
  draft.value = props.position
  await nextTick()
  image.value?.focus({ preventScroll: true })
}
function save() {
  if (draft.value === null) return
  const value = Math.round(draft.value)
  draft.value = null
  if (value !== props.position) emit('position', value)
}
function drag(event: PointerEvent) {
  const el = image.value
  if (draft.value === null || !el?.naturalWidth) return
  event.preventDefault()
  const { width, height } = el.getBoundingClientRect()
  const hidden = width * el.naturalHeight / el.naturalWidth - height
  if (hidden <= 0) return
  const start = draft.value
  el.setPointerCapture(event.pointerId)
  const onMove = (e: PointerEvent) => { draft.value = clamp(start - (e.clientY - event.clientY) / hidden * 100) }
  const stop = () => {
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerup', stop)
    el.removeEventListener('pointercancel', stop)
  }
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', stop)
  el.addEventListener('pointercancel', stop)
}
function onKeydown(event: KeyboardEvent) {
  if (draft.value === null) return
  const step = { ArrowUp: -5, ArrowDown: 5 }[event.key]
  if (step) draft.value = clamp(draft.value + step)
  else if (event.key === 'Enter') save()
  else if (event.key === 'Escape') draft.value = null
  else return
  event.preventDefault()
}
</script>

<template>
  <div class="group/cover relative h-[30vh] max-h-[280px] min-h-[160px] w-full bg-muted" data-testid="page-cover">
    <img
      v-if="!broken" ref="image" :src="src" draggable="false" class="block size-full object-cover outline-offset-[-3px]"
      :class="{ 'cursor-move touch-none': draft !== null }" :style="{ objectPosition: `50% ${draft ?? position}%` }"
      :alt="t('cover.alt')" :role="draft === null ? undefined : 'slider'" :tabindex="draft === null ? undefined : 0"
      :aria-label="draft === null ? undefined : t('cover.position')" :aria-valuenow="draft === null ? undefined : Math.round(draft)" aria-valuemin="0" aria-valuemax="100"
      @error="broken = true" @pointerdown="drag" @keydown="onKeydown"
    >
    <div v-else class="flex size-full items-center justify-center text-[13px] text-muted">
      {{ t('editor.image.unavailable') }}
    </div>
    <span v-if="uploading" role="status" class="absolute left-4 top-4 rounded-md bg-ink-900/80 px-2 py-1 text-xs text-white">{{ t('editor.image.uploading') }}</span>
    <template v-if="draft !== null">
      <span class="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded-md bg-ink-900/80 px-2.5 py-1 text-xs text-white">{{ t('cover.repositionHelp') }}</span>
      <div class="absolute bottom-3 right-5 flex gap-1.5">
        <UButton size="sm" color="neutral" variant="outline" @click="draft = null">
          {{ t('common.cancel') }}
        </UButton>
        <UButton size="sm" @click="save">
          {{ t('common.apply') }}
        </UButton>
      </div>
    </template>
    <div v-else-if="editable && !uploading" class="absolute bottom-3 right-5 flex gap-1.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/cover:opacity-100 pointer-coarse:opacity-100">
      <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-image" @click="emit('change')">
        {{ t('cover.change') }}
      </UButton>
      <UButton v-if="!broken" size="sm" color="neutral" variant="outline" icon="i-lucide-move-vertical" @click="startReposition">
        {{ t('cover.reposition') }}
      </UButton>
      <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-trash-2" @click="emit('remove')">
        {{ t('cover.remove') }}
      </UButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { UButton } from '#components'
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { useI18n } from '#imports'
import { CROP_HANDLES, type CropHandle, type CropRect, moveCrop, resizeCrop } from '../crop.ts'

const props = defineProps<{ src: string, rect: CropRect, width: number }>()
const emit = defineEmits<{ apply: [rect: CropRect, image: { width: number, ratio: number }], cancel: [] }>()
const { t } = useI18n()
const rect = ref<CropRect>({ ...props.rect })
const image = useTemplateRef<HTMLImageElement>('image')
const area = useTemplateRef<HTMLElement>('area')
onMounted(() => area.value?.focus({ preventScroll: true }))

const percent = (value: number) => `${value * 100}%`
const box = computed(() => ({ left: percent(rect.value.x), top: percent(rect.value.y), width: percent(rect.value.width), height: percent(rect.value.height) }))
const CURSORS: Record<CropHandle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }
const handleStyle = (handle: CropHandle) => ({
  left: handle.includes('w') ? '0' : handle.includes('e') ? '100%' : '50%',
  top: handle.includes('n') ? '0' : handle.includes('s') ? '100%' : '50%',
  cursor: CURSORS[handle],
})

const apply = (start: CropRect, handle: CropHandle | 'move', dx: number, dy: number) => {
  rect.value = handle === 'move' ? moveCrop(start, dx, dy) : resizeCrop(start, handle, dx, dy)
}
function drag(event: PointerEvent, handle: CropHandle | 'move') {
  const bounds = image.value!.getBoundingClientRect()
  const start = { ...rect.value }
  const target = event.currentTarget as HTMLElement
  target.focus({ preventScroll: true })
  target.setPointerCapture(event.pointerId)
  const onMove = (e: PointerEvent) => apply(start, handle, (e.clientX - event.clientX) / bounds.width, (e.clientY - event.clientY) / bounds.height)
  const stop = () => {
    target.removeEventListener('pointermove', onMove)
    target.removeEventListener('pointerup', stop)
    target.removeEventListener('pointercancel', stop)
  }
  target.addEventListener('pointermove', onMove)
  target.addEventListener('pointerup', stop)
  target.addEventListener('pointercancel', stop)
}
function nudge(event: KeyboardEvent, handle: CropHandle | 'move') {
  const step = event.shiftKey ? 0.1 : 0.01
  const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
  if (!delta) return
  event.preventDefault()
  apply(rect.value, handle, delta[0]!, delta[1]!)
}
function done() {
  const el = image.value
  if (!el?.naturalWidth) return
  emit('apply', rect.value, { width: el.getBoundingClientRect().width, ratio: el.naturalWidth / el.naturalHeight })
}
</script>

<template>
  <div
    class="mx-auto max-w-full select-none" :style="{ width: `${width}px` }" @mousedown.stop @dragstart.prevent.stop @keydown.stop
    @keydown.esc.prevent="emit('cancel')"
  >
    <div class="relative">
      <img ref="image" :src="src" alt="" draggable="false" class="w-full! max-h-none! max-w-none! rounded-none!">
      <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div class="absolute" :style="{ ...box, boxShadow: '0 0 0 9999px rgba(20, 20, 40, 0.55)' }" />
      </div>
      <div
        ref="area" role="group" tabindex="0" :aria-label="t('editor.image.cropArea')" class="absolute cursor-move touch-none outline-2 outline-white" :style="box"
        @pointerdown.prevent="drag($event, 'move')" @keydown="nudge($event, 'move')" @keydown.enter.prevent="done"
      >
        <button
          v-for="handle in CROP_HANDLES" :key="handle" type="button" :aria-label="t(`editor.image.handles.${handle}`)" :data-crop-handle="handle"
          class="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center" :style="handleStyle(handle)"
          @pointerdown.prevent.stop="drag($event, handle)" @keydown.stop="nudge($event, handle)" @keydown.esc="emit('cancel')"
        >
          <span class="size-3 rounded-full border-2 border-folio-500 bg-white" />
        </button>
      </div>
    </div>
    <div class="mt-2 flex justify-end gap-2">
      <UButton size="sm" color="neutral" variant="ghost" @click="emit('cancel')">
        {{ t('common.cancel') }}
      </UButton>
      <UButton size="sm" @click="done">
        {{ t('common.apply') }}
      </UButton>
    </div>
  </div>
</template>

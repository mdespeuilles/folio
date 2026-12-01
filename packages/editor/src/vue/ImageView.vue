<script setup lang="ts">
import { UIcon } from '#components'
import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from '#imports'
import { type CropRect, formatCrop, FULL_RECT, isFullRect, MIN_IMAGE_WIDTH, parseCrop, parseImageWidth } from '../crop.ts'
import { useEditorContext } from './context.ts'
import ImageCropper from './ImageCropper.vue'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const context = useEditorContext()
const input = useTemplateRef<HTMLInputElement>('input')
const over = ref(false)
const failed = ref(false)
const broken = ref(false)
const retry = ref(0)
const attrs = computed(() => props.node.attrs as { id: string | null, fileId: string | null, sourceUrl: string | null, width: number | null, crop: string | null })
const file = computed(() => (attrs.value.id ? context.uploads.get(attrs.value.id) : undefined))
const preview = ref<string>()
watch(file, (value) => {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = value ? URL.createObjectURL(value) : undefined
}, { immediate: true })
onBeforeUnmount(() => { if (preview.value) URL.revokeObjectURL(preview.value) })

const src = computed(() => preview.value ?? (attrs.value.fileId ? `${context.fileUrl(attrs.value.fileId)}${retry.value ? `?r=${retry.value}` : ''}` : undefined))
watch(() => attrs.value.fileId, () => { broken.value = false })

// Size: dragged locally, written once on release.
const frame = useTemplateRef<HTMLElement>('frame')
const dragged = ref<number>()
const crop = computed(() => parseCrop(attrs.value.crop))
const width = computed(() => dragged.value ?? parseImageWidth(attrs.value.width))
const currentWidth = ref(0)
const available = ref(0)
const measure = () => {
  currentWidth.value = Math.round(frame.value?.getBoundingClientRect().width ?? 0)
  available.value = Math.round(frame.value?.parentElement?.getBoundingClientRect().width ?? 0)
}
let observer: ResizeObserver | undefined
watch(frame, (el) => {
  observer?.disconnect()
  if (!el) return
  observer = new ResizeObserver(measure)
  observer.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())
const frameStyle = computed(() => ({
  width: width.value ? `${width.value}px` : undefined,
  aspectRatio: crop.value ? String(crop.value.ratio) : undefined,
}))
const imageStyle = computed(() => (crop.value && {
  position: 'absolute' as const, maxWidth: 'none', maxHeight: 'none', borderRadius: '0',
  width: `${100 / crop.value.width}%`, height: `${100 / crop.value.height}%`,
  left: `${-100 * crop.value.x / crop.value.width}%`, top: `${-100 * crop.value.y / crop.value.height}%`,
}))
const bounded = (value: number) => Math.round(Math.min(Math.max(value, MIN_IMAGE_WIDTH), Math.max(available.value, MIN_IMAGE_WIDTH)))
const resizable = computed(() => props.editor.isEditable && !file.value)

function startResize(event: PointerEvent, side: 1 | -1) {
  measure()
  const from = currentWidth.value
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  // The image is centered: both edges move together.
  const onMove = (e: PointerEvent) => { dragged.value = bounded(from + 2 * side * (e.clientX - event.clientX)) }
  const stop = (e: PointerEvent) => {
    target.removeEventListener('pointermove', onMove)
    target.removeEventListener('pointerup', stop)
    target.removeEventListener('pointercancel', stop)
    if (e.type === 'pointerup' && dragged.value && dragged.value !== from) props.updateAttributes({ width: dragged.value })
    dragged.value = undefined
  }
  target.addEventListener('pointermove', onMove)
  target.addEventListener('pointerup', stop)
  target.addEventListener('pointercancel', stop)
}
function resizeByKey(event: KeyboardEvent) {
  const step = { ArrowLeft: -20, ArrowRight: 20, ArrowDown: -20, ArrowUp: 20 }[event.key]
  if (!step) return
  event.preventDefault()
  measure()
  props.updateAttributes({ width: bounded(currentWidth.value + step) })
}

const cropping = ref(false)
const cropWidth = ref(0)
function startCrop() {
  measure()
  cropWidth.value = bounded(currentWidth.value / (crop.value?.width ?? 1))
  cropping.value = true
}
function applyCrop(rect: CropRect, image: { width: number, ratio: number }) {
  cropping.value = false
  props.updateAttributes(isFullRect(rect)
    ? { crop: null, width: Math.round(image.width) }
    : {
        crop: formatCrop({ ...rect, ratio: image.ratio * rect.width / rect.height }),
        width: Math.max(MIN_IMAGE_WIDTH, Math.round(image.width * rect.width)),
      })
}
const reset = () => props.updateAttributes({ width: null, crop: null })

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
      <ImageCropper v-if="cropping && src && !broken && editor.isEditable" :src="src" :rect="crop ?? FULL_RECT" :width="cropWidth" @apply="applyCrop" @cancel="cropping = false" />
      <div v-else-if="src && !broken" ref="frame" class="folio-image-frame group/image" :class="{ 'is-sized': width, 'is-cropped': crop }" :style="frameStyle">
        <img :src="src" :alt="node.textContent || t('editor.image.alt')" draggable="false" :style="imageStyle ?? undefined" @error="broken = true">
        <template v-if="resizable">
          <div
            v-for="side in ([-1, 1] as const)" :key="side" role="slider" tabindex="0" :aria-label="t(side < 0 ? 'editor.image.resizeLeft' : 'editor.image.resizeRight')"
            :aria-valuenow="currentWidth" :aria-valuemin="MIN_IMAGE_WIDTH" :aria-valuemax="Math.max(available, currentWidth)" :aria-valuetext="`${currentWidth} px`"
            class="folio-image-handle" :class="side < 0 ? 'left-0' : 'right-0'"
            @mousedown.prevent.stop @dragstart.prevent.stop @pointerdown.prevent.stop="startResize($event, side)" @keydown.stop="resizeByKey"
          >
            <span />
          </div>
          <div class="folio-image-tools" @mousedown.prevent.stop>
            <button type="button" :aria-label="t('editor.image.crop')" :title="t('editor.image.crop')" @click="startCrop">
              <UIcon name="i-lucide-crop" class="size-4" />
            </button>
            <button v-if="attrs.width || attrs.crop" type="button" :aria-label="t('editor.image.reset')" :title="t('editor.image.reset')" @click="reset">
              <UIcon name="i-lucide-rotate-ccw" class="size-4" />
            </button>
          </div>
        </template>
        <span v-if="file" role="status" class="absolute left-2 top-2 rounded-md bg-ink-900/80 px-2 py-1 text-xs text-white">{{ t('editor.image.uploading') }}</span>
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

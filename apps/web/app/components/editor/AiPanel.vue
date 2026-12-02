<script setup lang="ts">
import PublicDocument from '@folio/editor/public'
import type { Editor } from '@tiptap/vue-3'

const props = defineProps<{ editor: Editor, ai: ReturnType<typeof useAiWriter>, team: string }>()
const { t } = useI18n()
const { state, preview } = props.ai

const root = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const box = ref({ top: 0, left: 0, right: 0 })
const translating = ref(false)

/**
 * Fixed in the viewport, under the line it writes to or under the selection.
 * When that line scrolls away, the panel stays pinned to the edge of the page
 * area instead of following it, so the proposal and its buttons stay in view.
 */
function place() {
  const el = root.value
  const wrap = el?.parentElement
  if (!state.open || !el || !wrap || props.editor.isDestroyed) return
  const main = el.closest('#main')
  const area = main?.getBoundingClientRect()
  const header = main?.querySelector('header.sticky')?.getBoundingClientRect()
  const min = Math.max(area?.top ?? 0, header?.bottom ?? 0) + 8
  const max = (area?.bottom ?? window.innerHeight) - el.offsetHeight - 8
  const at = Math.min(state.mode === 'write' ? state.from : state.to, props.editor.state.doc.content.size)
  const below = props.editor.view.coordsAtPos(at).bottom + 6
  const rect = wrap.getBoundingClientRect()
  box.value = {
    top: Math.max(min, Math.min(below, max)),
    left: rect.left,
    right: document.documentElement.clientWidth - rect.right,
  }
}
watch(() => [state.open, state.from, state.to, state.output, state.status], () => nextTick(place))
let resizing: ResizeObserver | undefined
watch(root, (el) => {
  resizing?.disconnect()
  if (el) (resizing ??= new ResizeObserver(place)).observe(el)
})
onMounted(() => {
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, { capture: true, passive: true })
})
onBeforeUnmount(() => {
  resizing?.disconnect()
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, { capture: true })
})

watch(() => state.open, async (open) => {
  translating.value = false
  if (!open) return
  await nextTick()
  place()
  // Without `preventScroll`, focusing would scroll the page to the panel's
  // position before it is placed: the top of the page.
  input.value?.focus({ preventScroll: true })
})

const asking = computed(() => state.status === 'idle' || (state.status === 'error' && !state.lastAction))
const canSend = computed(() => state.instruction.trim().length > 0 && state.status !== 'streaming')
function send() {
  if (!canSend.value) return
  props.ai.run(state.mode === 'write' ? 'write' : 'custom')
}
function translate() {
  if (!state.language.trim()) state.language = t('ai.defaultLanguage')
  props.ai.run('translate')
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    props.ai.close()
  }
}
const fileUrl = (id: string, download?: boolean) => `/api/t/${props.team}/files/${id}${download ? '?download' : ''}`
const pageUrl = (id: string) => `/t/${props.team}/p/${id}`
</script>

<template>
  <div
    v-if="state.open" ref="root" role="dialog" :aria-label="t('ai.panel')" data-ai-panel
    class="fixed z-30 mx-auto max-w-[760px] rounded-xl border border-[#E6CCFF] bg-default shadow-[0_14px_36px_rgba(20,20,40,0.14)]"
    :style="{ top: `${box.top}px`, left: `${box.left}px`, right: `${box.right}px` }" @keydown="onKeydown"
  >
    <div v-if="preview" class="max-h-[50vh] overflow-y-auto border-b border-muted px-5 py-3" role="region" :aria-label="t('ai.preview')" aria-live="polite">
      <PublicDocument :content="preview" :file-url="fileUrl" :page-url="pageUrl" />
    </div>
    <p v-if="state.status === 'error'" role="alert" class="flex items-center gap-2 border-b border-muted px-4 py-2.5 text-sm text-error">
      <UIcon name="i-lucide-circle-alert" class="size-4 shrink-0" />{{ state.error }}
    </p>

    <div class="flex items-start gap-2 px-3 py-2.5">
      <UIcon name="i-lucide-sparkles" class="mt-1.5 size-4 shrink-0 text-ai-500" />
      <template v-if="state.status === 'streaming'">
        <span class="flex-1 py-1 text-sm font-medium text-ai-700">{{ t('ai.writing') }}</span>
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-square" :label="t('ai.stop')" @click="ai.close()" />
      </template>
      <template v-else-if="state.status === 'done'">
        <div class="flex flex-1 flex-wrap items-center gap-1.5">
          <UButton size="sm" class="bg-ai-500 hover:bg-ai-700" icon="i-lucide-check" :label="t('ai.accept')" @click="ai.accept()" />
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-arrow-down-to-line" :label="t('ai.insertBelow')" @click="ai.insertBelow()" />
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :label="t('ai.retry')" @click="ai.retry()" />
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :label="t('ai.cancel')" @click="ai.close()" />
        </div>
      </template>
      <template v-else-if="state.status === 'error' && state.lastAction">
        <div class="flex flex-1 flex-wrap items-center gap-1.5">
          <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-refresh-cw" :label="t('ai.retry')" @click="ai.retry()" />
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :label="t('ai.cancel')" @click="ai.close()" />
        </div>
      </template>
      <form v-else-if="asking" class="flex flex-1 items-start gap-2" @submit.prevent="send">
        <textarea
          ref="input" v-model="state.instruction" rows="1" :aria-label="t(state.mode === 'write' ? 'ai.instructionWrite' : 'ai.instructionSelection')"
          :placeholder="t(state.mode === 'write' ? 'ai.instructionWrite' : 'ai.instructionSelection')" maxlength="4000"
          class="field-sizing-content max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1 text-[15px] outline-none placeholder:text-dimmed"
          @keydown.enter.exact.prevent="send"
        />
        <UButton type="submit" size="sm" class="bg-ai-500 hover:bg-ai-700" icon="i-lucide-arrow-up" :aria-label="t('ai.send')" :disabled="!canSend" />
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('ai.cancel')" @click="ai.close()" />
      </form>
    </div>

    <div v-if="state.mode === 'selection' && asking" class="border-t border-muted p-1.5">
      <p class="px-2.5 pt-1 pb-1.5 text-xs font-semibold text-muted">{{ t('ai.actionsTitle') }}</p>
      <div v-if="translating" class="flex items-center gap-2 px-2.5 pb-1.5">
        <UInput v-model="state.language" size="sm" class="flex-1" autofocus :aria-label="t('ai.language')" :placeholder="t('ai.defaultLanguage')" @keydown.enter.prevent="translate" />
        <UButton size="sm" class="bg-ai-500 hover:bg-ai-700" :label="t('ai.actions.translate')" @click="translate" />
      </div>
      <div v-else class="grid grid-cols-2 gap-0.5">
        <button
          v-for="action in AI_SELECTION_ACTIONS" :key="action" type="button"
          class="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-elevated"
          @click="action === 'translate' ? (translating = true) : ai.run(action)"
        >
          <UIcon :name="AI_ACTION_ICONS[action]" class="size-4 text-ai-500" />{{ t(`ai.actions.${action}`) }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import PublicDocument from '@folio/editor/public'

const { t } = useI18n()
const route = useRoute()
const { slug, byId } = usePages()
const { open, messages, busy, ask, retry, stop, clear } = useAssistant()
const question = ref('')
const withPage = ref(true)
const input = useTemplateRef<HTMLTextAreaElement>('input')
const list = useTemplateRef<HTMLElement>('list')

/** The page open beside the panel, if any: the assistant reads it first. */
const currentPage = computed(() => {
  const id = route.params.page
  return typeof id === 'string' ? byId.value.get(id) ?? null : null
})
const pageId = () => (withPage.value && currentPage.value ? currentPage.value.id : undefined)
const ref_ = (id: string) => {
  const page = byId.value.get(id)
  return page ? { id: page.id, title: page.title || t('page.untitled'), icon: page.icon, color: page.color } : null
}
const pageUrl = (id: string) => `/t/${slug.value}/p/${id}`
const fileUrl = (id: string) => `/api/t/${slug.value}/files/${id}`

function send() {
  const text = question.value.trim()
  if (!text || busy.value) return
  question.value = ''
  ask(text, pageId())
}
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  send()
}

watch(open, async (value) => {
  if (!value) return
  await nextTick()
  input.value?.focus()
})
// Follows the answer as it is written.
watch(() => messages.value.map(item => item.content.length).join(), async () => {
  await nextTick()
  list.value?.scrollTo({ top: list.value.scrollHeight })
})
defineShortcuts({ meta_j: { usingInput: true, handler: () => { open.value = !open.value } } })
</script>

<template>
  <aside
    v-if="open" :aria-label="t('assistant.title')"
    class="flex h-full w-[380px] shrink-0 flex-col border-l border-default bg-default max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:w-full max-md:max-w-[420px] max-md:shadow-xl"
  >
    <header class="flex items-center gap-2 border-b border-muted px-3 py-2.5">
      <span aria-hidden="true" class="flex size-6 items-center justify-center rounded-md bg-ai-50 text-ai-500"><UIcon name="i-lucide-sparkles" class="size-3.5" /></span>
      <h2 class="flex-1 text-sm font-semibold">
        {{ t('assistant.title') }}
      </h2>
      <UButton icon="i-lucide-square-pen" color="neutral" variant="ghost" size="sm" :aria-label="t('assistant.clear')" :disabled="!messages.length" @click="clear()" />
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" :aria-label="t('assistant.close')" @click="open = false" />
    </header>

    <div ref="list" class="flex-1 overflow-y-auto px-4 py-3" role="log" aria-live="polite" :aria-label="t('assistant.conversation')">
      <p v-if="!messages.length" class="mt-6 text-center text-sm text-muted">
        {{ t('assistant.empty') }}
      </p>
      <template v-for="(item, index) in messages" :key="item.id">
        <div v-if="item.role === 'user'" class="mb-3 ml-8 whitespace-pre-wrap rounded-xl bg-elevated px-3 py-2 text-sm" data-testid="assistant-question">
          {{ item.content }}
        </div>
        <div v-else class="mb-5 text-sm" data-testid="assistant-answer">
          <p v-if="item.status === 'streaming' && !item.content" class="flex items-center gap-2 text-muted">
            <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />{{ t('assistant.searching') }}
          </p>
          <PublicDocument v-else-if="answerDocument(item.content, item.sources, ref_)" class="assistant-answer" :content="answerDocument(item.content, item.sources, ref_)!" :file-url="fileUrl" :page-url="pageUrl" />
          <div v-if="item.status === 'error'" class="mt-1 flex items-center gap-2 text-error" role="alert">
            <span class="flex-1">{{ item.error }}</span>
            <UButton v-if="index === messages.length - 1" size="xs" color="neutral" variant="outline" :label="t('ai.retry')" @click="retry(pageId())" />
          </div>
          <div v-if="item.status === 'done' && citedSources(item.content, item.sources).length" class="mt-2 flex flex-wrap items-center gap-1.5">
            <span class="text-xs text-muted">{{ t('assistant.sources') }}</span>
            <NuxtLink
              v-for="source in citedSources(item.content, item.sources)" :key="source.n" :to="pageUrl(source.id)"
              class="flex max-w-full items-center gap-1.5 rounded-md bg-muted px-1.5 py-0.5 text-xs hover:bg-elevated"
            >
              <span class="text-muted">{{ source.n }}</span>
              <PageTile v-if="byId.get(source.id)" :icon="byId.get(source.id)!.icon" :color="byId.get(source.id)!.color" class="size-4!" />
              <span class="truncate">{{ byId.get(source.id)?.title || source.title || t('page.untitled') }}</span>
            </NuxtLink>
          </div>
        </div>
      </template>
    </div>

    <form class="border-t border-muted p-3" @submit.prevent="send">
      <label v-if="currentPage" class="mb-2 flex cursor-pointer items-center gap-2 text-xs text-muted">
        <USwitch v-model="withPage" size="xs" />
        <span class="truncate">{{ t('assistant.withPage', { title: currentPage.title || t('page.untitled') }) }}</span>
      </label>
      <div class="flex items-end gap-2">
        <textarea
          ref="input" v-model="question" rows="2" maxlength="8000" :placeholder="t('assistant.placeholder')" :aria-label="t('assistant.placeholder')"
          class="max-h-40 min-h-[52px] flex-1 resize-none rounded-lg border border-default bg-default px-3 py-2 text-sm outline-none focus:border-primary"
          @keydown="onKeydown"
        />
        <UButton v-if="busy" icon="i-lucide-square" color="neutral" variant="outline" :aria-label="t('ai.stop')" @click="stop()" />
        <UButton v-else type="submit" class="bg-ai-500 hover:bg-ai-700" icon="i-lucide-arrow-up" :disabled="!question.trim()" :aria-label="t('ai.send')" />
      </div>
    </form>
  </aside>
</template>

<style scoped>
/* The page styles, at the scale of the panel. */
.assistant-answer.folio-doc { font-size: 14px; line-height: 1.55; min-height: 0; padding-bottom: 0; }
.assistant-answer :deep(> *) { margin: 0; padding: 2px 0; }
.assistant-answer :deep(h1), .assistant-answer :deep(h2), .assistant-answer :deep(h3) { font-size: 15px; margin-top: 8px; }
.assistant-answer :deep(.folio-mention[data-mention='page']) { font-size: 0.9em; }
</style>

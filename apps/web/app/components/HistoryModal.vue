<script setup lang="ts">
import PublicDocument from '@folio/editor/public'
import type { JSONContent } from '@tiptap/core'

interface Author { id: string, name: string, agent?: string }
interface VersionItem { id: string, title: string, kind: 'auto' | 'before' | 'restored', authors: Author[], createdAt: string }
const { pageId } = defineProps<{ pageId: string }>()
const open = defineModel<boolean>('open', { required: true })
const { t, locale } = useI18n()
const { slug } = usePages()
const { show } = useApiError()
const toast = useToast()
const base = computed(() => `/api/t/${slug.value}/pages/${pageId}/versions`)
const versions = ref<VersionItem[]>()
const selected = ref<string>()
const preview = ref<VersionItem & { content: JSONContent }>()
const confirming = ref(false)
const restoring = ref(false)

const date = (value: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const who = (author: Author) => (author.agent ? t(`history.agent.${author.agent}`, { name: author.name || t('history.someone') }) : author.name || t('history.someone'))
const fileUrl = (id: string, download?: boolean) => `/api/t/${slug.value}/files/${id}${download ? '?download' : ''}`
const pageUrl = (id: string) => `/t/${slug.value}/p/${id}`

watch(open, async (value) => {
  versions.value = undefined
  preview.value = undefined
  selected.value = undefined
  if (!value) return
  try {
    versions.value = await $fetch<VersionItem[]>(base.value)
    if (versions.value[0]) select(versions.value[0].id)
  }
  catch (e) {
    open.value = false
    show(e)
  }
}, { immediate: true })

async function select(id: string) {
  selected.value = id
  try {
    const version = await $fetch<VersionItem & { content: JSONContent }>(`${base.value}/${id}`)
    if (selected.value === id) preview.value = version
  }
  catch (e) { show(e) }
}

async function restore() {
  if (!preview.value || restoring.value) return
  restoring.value = true
  try {
    await $fetch(`${base.value}/${preview.value.id}/restore`, { method: 'POST' })
    toast.add({ title: t('history.restored'), icon: 'i-lucide-check', color: 'success' })
    open.value = false
  }
  catch (e) { show(e) }
  restoring.value = false
}
</script>

<template>
  <UModal v-model:open="open" :title="t('history.title')" :description="t('history.help')" :ui="{ content: 'max-w-5xl', body: 'p-0!' }">
    <template #body>
      <p v-if="versions && !versions.length" class="p-6 text-sm text-muted">
        {{ t('history.none') }}
      </p>
      <div v-else class="grid h-[70vh] grid-cols-[260px_1fr] max-md:grid-cols-1">
        <ul class="overflow-y-auto border-r border-default p-2 max-md:max-h-48 max-md:border-r-0 max-md:border-b" :aria-label="t('history.list')">
          <li v-for="version in versions" :key="version.id">
            <button
              type="button" class="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-elevated"
              :class="{ 'bg-sky-50': selected === version.id }" :aria-current="selected === version.id ? 'true' : undefined" @click="select(version.id)"
            >
              <span class="font-medium">{{ date(version.createdAt) }}</span>
              <span v-if="version.kind !== 'auto'" class="text-[12.5px] font-medium text-primary">{{ t(`history.kind.${version.kind}`) }}</span>
              <span v-if="version.authors.length" class="truncate text-[12.5px] text-muted">{{ version.authors.map(who).join(', ') }}</span>
            </button>
          </li>
        </ul>
        <section class="flex min-h-0 flex-col" :aria-label="t('history.preview')">
          <div class="flex-1 overflow-y-auto px-8 py-6">
            <template v-if="preview">
              <h2 class="mb-4 text-[28px] font-bold leading-tight wrap-anywhere">
                {{ preview.title || t('page.untitled') }}
              </h2>
              <PublicDocument :content="preview.content" :file-url="fileUrl" :page-url="pageUrl" />
            </template>
          </div>
          <div class="flex items-center justify-between gap-3 border-t border-default px-6 py-3">
            <p class="text-[13px] text-muted">
              {{ t('history.restoreHelp') }}
            </p>
            <UButton :disabled="!preview" :loading="restoring" icon="i-lucide-rotate-ccw" @click="confirming = true">
              {{ t('history.restore') }}
            </UButton>
          </div>
        </section>
      </div>
      <ConfirmModal
        v-model:open="confirming" :title="t('history.confirmTitle', { date: preview ? date(preview.createdAt) : '' })"
        :description="t('history.confirmHelp')" :action="t('history.restore')" @confirm="restore()"
      />
    </template>
  </UModal>
</template>

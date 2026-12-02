<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const props = defineProps<{ page: PageItem, readonly: boolean }>()
const { t } = useI18n()
const { slug, ancestors, byId, update, setCover, refresh, restore } = usePages()
const { trashPage } = usePageActions()
const { isFavorite, toggle: toggleFavorite } = useFavorites()
const { show } = useApiError()
const config = useRuntimeConfig()

const session = shallowRef<ReturnType<typeof openPageDocument>>()
const status = computed(() => session.value?.status.value ?? 'connecting')
const synced = computed(() => session.value?.synced.value ?? false)
const editable = computed(() => !props.readonly && !(session.value?.readOnly.value ?? false) && status.value !== 'outdated')
const pageEditor = useTemplateRef<{ editor: import('@tiptap/vue-3').Editor, focusStart: (text?: string) => void }>('pageEditor')

// Title: typed locally, saved with a short delay, never left unsaved.
const title = ref(props.page.title)
const titleInput = useTemplateRef<HTMLTextAreaElement>('titleInput')
let timer: ReturnType<typeof setTimeout> | undefined
let dirty = false
async function saveTitle(keepalive = false) {
  clearTimeout(timer)
  if (!dirty) return
  dirty = false
  try {
    await update(props.page.id, { title: title.value }, { keepalive })
    session.value?.provider.sendStateless('meta-changed')
  }
  catch (e) {
    dirty = true
    timer = setTimeout(saveTitle, 3000)
    show(e)
  }
}
function onTitleInput(event: Event) {
  title.value = (event.target as HTMLTextAreaElement).value.replace(/\n/g, ' ').slice(0, 300)
  dirty = true
  clearTimeout(timer)
  timer = setTimeout(saveTitle, 400)
}
watch(() => props.page.title, (value) => { if (!dirty) title.value = value })
async function fitTitle() {
  await nextTick()
  const el = titleInput.value
  if (!el) return
  el.style.height = '0'
  el.style.height = `${el.scrollHeight}px`
}
watch(title, fitTitle)
function onTitleKeydown(event: KeyboardEvent) {
  const el = event.target as HTMLTextAreaElement
  if (event.isComposing) return
  if (event.key === 'Enter') {
    event.preventDefault()
    const rest = title.value.slice(el.selectionEnd)
    if (rest) {
      title.value = title.value.slice(0, el.selectionStart)
      dirty = true
      saveTitle()
    }
    pageEditor.value?.focusStart(rest)
  }
  else if (event.key === 'ArrowDown' && el.selectionEnd === el.value.length) {
    event.preventDefault()
    pageEditor.value?.focusStart()
  }
}
function focusTitle() {
  const el = titleInput.value
  el?.focus()
  el?.setSelectionRange(el.value.length, el.value.length)
}

const onPageHide = () => { saveTitle(true) }
onMounted(() => {
  session.value = openPageDocument(slug.value, props.page.id, config.public.collabUrl)
  session.value.metaListeners.add(refresh)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('resize', fitTitle)
  fitTitle()
  document.fonts?.ready.then(fitTitle)
  if (!props.page.title && !props.readonly) titleInput.value?.focus()
})
onBeforeUnmount(() => {
  saveTitle(true)
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('resize', fitTitle)
  session.value?.metaListeners.delete(refresh)
  session.value?.release()
})

const setMeta = async (patch: { icon?: string, color?: string, fullWidth?: boolean, coverPosition?: number }) => {
  await update(props.page.id, patch).catch(show)
  session.value?.provider.sendStateless('meta-changed')
}

const coverInput = useTemplateRef<HTMLInputElement>('coverInput')
const coverPreview = ref<string>()
const coverSrc = computed(() => coverPreview.value ?? (props.page.coverFileId ? `/api/t/${slug.value}/files/${props.page.coverFileId}` : undefined))
async function changeCover(file?: File) {
  if (coverPreview.value) return
  if (file) coverPreview.value = URL.createObjectURL(file)
  try {
    await setCover(props.page.id, file ? await uploadPageFile(slug.value, props.page.id, file, { imageOnly: true }) : null)
    session.value?.provider.sendStateless('meta-changed')
  }
  catch (e) { show(e) }
  finally {
    if (coverPreview.value) URL.revokeObjectURL(coverPreview.value)
    coverPreview.value = undefined
  }
}
function onCoverPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) changeCover(file)
}

const share = ref<ShareInfo | null>(null)
const shareOpen = ref(false)
const isPublic = computed(() => {
  const own = share.value?.share
  return !!share.value?.inheritedFrom.length || (!!own?.enabled && (!own.expiresAt || new Date(own.expiresAt).getTime() > Date.now()))
})
const loadShare = async () => { share.value = await $fetch<ShareInfo>(`/api/t/${slug.value}/pages/${props.page.id}/share`) }
async function openShare() {
  try { await loadShare() }
  catch (e) { show(e); return }
  shareOpen.value = true
}
onMounted(() => { if (!props.readonly) loadShare().catch(() => {}) })

async function runExport(format: ExportFormat) {
  const editor = pageEditor.value?.editor
  if (!editor) return
  try {
    const { filename, blob } = await exportPage({
      format, page: { ...props.page, title: title.value }, content: editor.getJSON(), team: slug.value, untitled: t('page.untitled'),
      titleOf: id => byId.value.get(id)?.title,
    })
    downloadBlob(filename, blob)
  }
  catch { show({ data: { data: { code: 'export_failed' } } }) }
}

const path = computed(() => ancestors(props.page.id))
const moveOpen = ref(false)
const historyOpen = ref(false)
const menu = computed<DropdownMenuItem[][]>(() => [
  [{ label: t('page.fullWidth'), icon: 'i-lucide-move-horizontal', type: 'checkbox', checked: props.page.fullWidth, onUpdateChecked: (fullWidth: boolean) => { setMeta({ fullWidth }) } }],
  [
    { label: t('page.moveTo'), icon: 'i-lucide-arrow-right', onSelect: () => { moveOpen.value = true } },
    { label: t('history.title'), icon: 'i-lucide-history', onSelect: () => { historyOpen.value = true } },
  ],
  [
    { label: t('export.markdown'), icon: 'i-lucide-file-down', disabled: !synced.value, onSelect: () => { runExport('markdown') } },
    { label: t('export.json'), icon: 'i-lucide-braces', disabled: !synced.value, onSelect: () => { runExport('json') } },
  ],
  [{ label: t('page.trash'), icon: 'i-lucide-trash-2', color: 'error', onSelect: () => { trashPage(props.page.id) } }],
])
const STATUS_ICONS = { connecting: 'i-lucide-loader-circle', saving: 'i-lucide-cloud-upload', saved: 'i-lucide-cloud-check', offline: 'i-lucide-cloud-off', denied: 'i-lucide-ban', outdated: 'i-lucide-refresh-cw' }
const onMarginDown = useMarginSelection(() => (editable.value ? pageEditor.value?.editor : undefined))
</script>

<template>
  <div class="flex min-h-full flex-col">
    <header class="sticky top-0 z-20 flex min-h-12 flex-wrap items-center gap-3 bg-default/95 px-5 py-2.5 max-md:pl-14">
      <nav :aria-label="t('nav.breadcrumb')" class="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-muted">
        <template v-for="(item, index) in path" :key="item.id">
          <span v-if="index" aria-hidden="true">›</span>
          <NuxtLink
            :to="`/t/${slug}/p/${item.id}`" class="flex min-w-0 items-center gap-1.5 rounded hover:text-default" :class="{ 'font-medium text-default': item.id === page.id }"
            :aria-current="item.id === page.id ? 'page' : undefined"
          >
            <PageTile :icon="item.icon" :color="item.color" size="xs" /><span class="truncate">{{ item.title || t('page.untitled') }}</span>
          </NuxtLink>
        </template>
      </nav>
      <span role="status" class="flex items-center gap-1.5 text-xs" :class="['offline', 'denied', 'outdated'].includes(status) ? 'text-error' : 'text-muted'" data-testid="sync-status" :data-status="status">
        <UIcon :name="STATUS_ICONS[status]" class="size-4" :class="{ 'animate-spin': status === 'connecting' }" />{{ t(`sync.${status}`) }}
      </span>
      <UButton
        v-if="!readonly" size="sm" :color="isPublic ? 'success' : 'neutral'" variant="ghost" :icon="isPublic ? 'i-lucide-globe' : 'i-lucide-share-2'" :title="isPublic ? t('share.isPublic') : undefined" data-testid="share-button"
        @click="openShare"
      >
        {{ t(isPublic ? 'share.public' : 'share.button') }}
      </UButton>
      <UButton
        v-if="!readonly" icon="i-lucide-star" :color="isFavorite(page.id) ? 'warning' : 'neutral'" variant="ghost" :aria-pressed="isFavorite(page.id)"
        :aria-label="t(isFavorite(page.id) ? 'favorites.remove' : 'favorites.add')" :title="t(isFavorite(page.id) ? 'favorites.remove' : 'favorites.add')" :ui="{ leadingIcon: isFavorite(page.id) ? '[&_path]:fill-current' : '' }" @click="toggleFavorite(page.id)"
      />
      <UDropdownMenu v-if="!readonly" :items="menu" :content="{ align: 'end' }">
        <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" :aria-label="t('page.options')" />
      </UDropdownMenu>
    </header>
    <div v-if="readonly" class="flex items-center justify-center gap-3 bg-ruby-50 px-4 py-2 text-sm text-error">
      {{ t('trash.banner') }}
      <UButton size="sm" color="error" variant="outline" @click="restore(page.id).then(() => reloadNuxtApp()).catch(show)">
        {{ t('trash.restore') }}
      </UButton>
    </div>
    <PageCover
      v-if="coverSrc" :src="coverSrc" :position="coverPreview ? 50 : page.coverPosition" :editable="editable" :uploading="!!coverPreview"
      @change="coverInput?.click()" @remove="changeCover()" @position="coverPosition => setMeta({ coverPosition })"
    />
    <input ref="coverInput" type="file" class="hidden" :accept="IMAGE_TYPES.join(',')" data-testid="cover-input" @change="onCoverPicked">
    <div class="flex-1" @mousedown="onMarginDown">
      <article class="group/page mx-auto w-full px-5 pb-24" :class="[page.fullWidth ? 'sm:px-24' : 'max-w-[760px] sm:px-12', coverSrc ? '-mt-7' : 'pt-14']" :data-full-width="page.fullWidth">
        <div v-if="editable && !coverSrc" class="-mt-9 h-9 opacity-0 transition-opacity focus-within:opacity-100 group-hover/page:opacity-100 pointer-coarse:opacity-100">
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-image" class="-ml-2.5" @click="coverInput?.click()">
            {{ t('cover.add') }}
          </UButton>
        </div>
        <UPopover v-if="!readonly" :content="{ align: 'start' }">
          <button type="button" class="relative mb-5 cursor-pointer rounded-[14px]" :aria-label="t('page.changeIcon')">
            <PageTile :icon="page.icon" :color="page.color" size="lg" />
          </button>
          <template #content>
            <IconPicker :icon="page.icon" :color="page.color" @update="setMeta" />
          </template>
        </UPopover>
        <PageTile v-else :icon="page.icon" :color="page.color" size="lg" class="relative mb-5" />
        <h1>
          <textarea
            ref="titleInput" rows="1" :value="title" :readonly="!editable" maxlength="300" :placeholder="t('page.untitled')" :aria-label="t('page.titleLabel')"
            class="mb-4 block w-full resize-none overflow-hidden text-[40px] font-bold leading-[1.15] tracking-[-0.02em] outline-none placeholder:text-ink-300"
            @input="onTitleInput" @keydown="onTitleKeydown" @blur="saveTitle()"
          />
        </h1>
        <EditorPageEditor v-if="session && synced" ref="pageEditor" :team="slug" :page-id="page.id" :doc="session.doc" :editable="editable" @escape-top="focusTitle" />
        <p v-else-if="status === 'denied' || status === 'outdated'" class="text-error">
          {{ t(`sync.${status}`) }}
        </p>
        <div v-else class="flex flex-col gap-3" aria-hidden="true">
          <USkeleton v-for="width in ['w-full', 'w-5/6', 'w-2/3']" :key="width" class="h-5" :class="width" />
        </div>
      </article>
    </div>
    <ShareModal v-model:open="shareOpen" v-model:state="share" :page-id="page.id" />
    <MovePageModal v-if="moveOpen" v-model:open="moveOpen" :page-id="page.id" />
    <HistoryModal v-if="historyOpen" v-model:open="historyOpen" :page-id="page.id" />
  </div>
</template>

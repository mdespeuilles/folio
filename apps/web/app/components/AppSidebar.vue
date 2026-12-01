<script setup lang="ts">
const { t } = useI18n()
const { slug, tree, create } = usePages()
const { show } = useApiError()
const trashOpen = ref(false)
const searchOpen = ref(false)
const { importing, importFiles } = usePageImport()
const importInput = useTemplateRef<HTMLInputElement>('importInput')
function onImport(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...input.files ?? []]
  input.value = ''
  importFiles(files)
}
// With text selected in the editor, Ctrl K edits its link instead (FormatBar).
defineShortcuts({ meta_k: { usingInput: true, handler: () => { searchOpen.value = true } } })

async function newPage(parentId: string | null = null) {
  try { await navigateTo(`/t/${slug.value}/p/${(await create({ parentId })).id}`) }
  catch (e) { show(e) }
}
</script>

<template>
  <nav :aria-label="t('nav.main')" class="flex h-full w-[248px] shrink-0 flex-col border-r border-default bg-muted px-2.5 py-3.5 text-sm">
    <TeamSwitcher class="mb-2" />
    <button type="button" class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] hover:bg-elevated" aria-keyshortcuts="Control+K" @click="searchOpen = true">
      <UIcon name="i-lucide-search" class="size-[18px] text-toned" />{{ t('search.open') }}<span aria-hidden="true" class="ml-auto text-xs text-muted">{{ t('search.shortcut') }}</span>
    </button>
    <button type="button" class="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] hover:bg-elevated" @click="newPage()">
      <span aria-hidden="true" class="flex size-[18px] items-center justify-center rounded-full bg-folio-400 text-white">
        <UIcon name="i-lucide-plus" class="size-3" />
      </span>
      {{ t('page.new') }}
    </button>
    <p id="pages-heading" class="flex items-center gap-2 px-2.5 pb-1.5 pt-4 text-[13px] font-semibold">
      {{ t('nav.pages') }}
    </p>
    <div class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
      <PageTree v-if="tree.length" :nodes="tree" aria-labelledby="pages-heading" @create="newPage" />
      <p v-else class="px-2.5 py-1 text-muted">
        {{ t('nav.noPages') }}
      </p>
    </div>
    <div class="flex justify-around border-t border-default pt-2.5">
      <UTooltip :text="t('trash.title')">
        <UButton icon="i-lucide-trash-2" color="neutral" variant="ghost" :aria-label="t('trash.title')" @click="trashOpen = true" />
      </UTooltip>
      <UTooltip :text="t('import.title')">
        <UButton icon="i-lucide-download" color="neutral" variant="ghost" :loading="importing" :aria-label="t('import.title')" @click="importInput?.click()" />
      </UTooltip>
      <input ref="importInput" type="file" multiple accept=".md,.markdown,.txt,text/markdown" class="hidden" data-testid="import-input" @change="onImport">
    </div>
    <SearchModal v-model:open="searchOpen" />
    <TrashModal v-model:open="trashOpen" />
  </nav>
</template>

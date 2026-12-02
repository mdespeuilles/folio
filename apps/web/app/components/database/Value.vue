<script setup lang="ts">
import { type CellValue, type Field, isFileField } from '@folio/db/model'

const props = defineProps<{ field: Field, value: CellValue | undefined }>()
const { t } = useI18n()
const { slug, byId } = usePages()
const { text } = useValueFormat()
const known = inject(DATABASE_FILES, ref([]))
const files = computed(() => (Array.isArray(props.value) && isFileField(props.field) ? props.value : []).flatMap(id => known.value.find(file => file.id === id) ?? []))
const fileUrl = (id: string) => `/api/t/${slug.value}/files/${id}`
const options = computed(() => {
  const ids = Array.isArray(props.value) ? props.value : [props.value]
  return ids.flatMap(id => props.field.options?.find(option => option.id === id) ?? [])
})
// A trashed page comes back with its link when it is restored.
const pages = computed(() => (Array.isArray(props.value) ? props.value : []).flatMap(id => byId.value.get(id) ?? []))
const host = computed(() => {
  try { return new URL(String(props.value)).host.replace(/^www\./, '') + new URL(String(props.value)).pathname.replace(/\/$/, '') }
  catch { return '' }
})
</script>

<template>
  <span v-if="value === undefined" />
  <span v-else-if="field.type === 'select' || field.type === 'multiSelect'" class="flex flex-wrap gap-1"><DatabaseOption v-for="option in options" :key="option.id" :option="option" /></span>
  <UIcon v-else-if="field.type === 'checkbox'" name="i-lucide-square-check" class="size-4 text-primary" :aria-label="t('database.checked')" />
  <a v-else-if="field.type === 'url'" :href="String(value)" target="_blank" rel="noopener noreferrer nofollow" class="block truncate text-primary underline decoration-folio-200 underline-offset-3" @click.stop>{{ host }}</a>
  <span v-else-if="field.type === 'relation'" class="flex flex-wrap gap-1">
    <NuxtLink
      v-for="page in pages" :key="page.id" :to="`/t/${slug}/p/${page.id}`" class="inline-flex max-w-full items-center gap-1.5 rounded-md bg-elevated px-2 py-0.5 hover:bg-accented" @click.stop
    >
      <PageTile :icon="page.icon" :color="page.color" size="xs" /><span class="truncate">{{ page.title || t('page.untitled') }}</span>
    </NuxtLink>
  </span>
  <span v-else-if="isFileField(field)" class="flex flex-wrap gap-1">
    <template v-for="file in files" :key="file.id">
      <a v-if="field.type === 'image' && isImageType(file.mime)" :href="fileUrl(file.id)" target="_blank" rel="noopener" class="block shrink-0" :title="file.filename" @click.stop>
        <img :src="fileUrl(file.id)" :alt="file.filename" loading="lazy" class="h-8 w-auto max-w-24 rounded border border-default object-cover">
      </a>
      <a v-else :href="fileUrl(file.id)" target="_blank" rel="noopener" class="inline-flex max-w-full items-center gap-1 rounded-md bg-elevated px-2 py-0.5 hover:bg-accented" @click.stop>
        <UIcon name="i-lucide-paperclip" class="size-3.5 shrink-0 text-muted" /><span class="truncate">{{ file.filename }}</span>
      </a>
    </template>
  </span>
  <span v-else-if="field.type === 'text' && field.multiline" class="block whitespace-pre-line break-words">{{ value }}</span>
  <span v-else class="block truncate" :class="{ tabular: field.type === 'number' || field.type === 'currency' }">{{ text(field, value) }}</span>
</template>

<style scoped>
.tabular { font-variant-numeric: tabular-nums; }
</style>

<script setup lang="ts">
import type { Field, RowValues } from '@folio/db/model'

interface PageRef { id: string, title: string, icon: string, color: string }
interface FileRef { id: string, filename: string, mime: string }
const props = defineProps<{ database: { title: string, type: 'table' | 'list', fields: Field[], rows: { id: string, values: RowValues }[], pages: PageRef[], files?: FileRef[] } | null, pageUrl: (id: string) => string, fileUrl: (id: string, download?: boolean) => string }>()
const { t } = useI18n()
const { text } = useValueFormat()
const PAGE = 100
const limit = ref(PAGE)
const rows = computed(() => props.database?.rows.slice(0, limit.value) ?? [])
const options = (field: Field, values: RowValues) => [values[field.id] ?? []].flat().flatMap(id => field.options?.find(option => option.id === id) ?? [])
const linked = (field: Field, values: RowValues) => [values[field.id] ?? []].flat().flatMap(id => props.database?.pages.find(page => page.id === id) ?? [])
const attached = (field: Field, values: RowValues) => [values[field.id] ?? []].flat().flatMap(id => props.database?.files?.find(file => file.id === id) ?? [])
const isNumeric = (field: Field) => field.type === 'number' || field.type === 'currency'
</script>

<template>
  <div v-if="!database" class="my-1.5 flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1.5 text-muted">
    <UIcon name="i-lucide-lock" class="size-4" />{{ t('public.privateDatabase') }}
  </div>
  <section v-else class="database-view my-2" :aria-label="database.title || t('database.untitled')">
    <p v-if="database.title" class="mb-1 text-[17px] font-bold">
      {{ database.title }}
    </p>
    <div class="overflow-x-auto">
      <table class="database-table w-full" style="table-layout: auto; min-width: 100%">
        <thead>
          <tr><th v-for="field in database.fields" :key="field.id" scope="col" :class="{ 'text-right': isNumeric(field) }">{{ field.name }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.id">
            <td v-for="(field, index) in database.fields" :key="field.id" :class="{ 'text-right': isNumeric(field), 'font-medium': !index }">
              <span v-if="field.type === 'select' || field.type === 'multiSelect'" class="flex flex-wrap gap-1"><DatabaseOption v-for="option in options(field, row.values)" :key="option.id" :option="option" /></span>
              <template v-else-if="field.type === 'checkbox'">
                <UIcon v-if="row.values[field.id]" name="i-lucide-square-check" class="size-4 text-primary" :aria-label="t('database.checked')" />
              </template>
              <a v-else-if="field.type === 'url' && row.values[field.id]" :href="String(row.values[field.id])" target="_blank" rel="noopener noreferrer nofollow" class="text-primary! underline!">{{ row.values[field.id] }}</a>
              <span v-else-if="field.type === 'relation'" class="flex flex-wrap gap-1">
                <NuxtLink v-for="page in linked(field, row.values)" :key="page.id" :to="pageUrl(page.id)" class="inline-flex items-center gap-1.5 rounded-md bg-elevated px-2 py-0.5"><PageTile :icon="page.icon" :color="page.color" size="xs" />{{ page.title || t('page.untitled') }}</NuxtLink>
              </span>
              <span v-else-if="field.type === 'file' || field.type === 'image'" class="flex flex-wrap gap-1">
                <template v-for="file in attached(field, row.values)" :key="file.id">
                  <a v-if="field.type === 'image' && isImageType(file.mime)" :href="fileUrl(file.id)" target="_blank" rel="noopener" :title="file.filename"><img :src="fileUrl(file.id)" :alt="file.filename" loading="lazy" class="h-10 w-auto max-w-32 rounded border border-default object-cover"></a>
                  <a v-else :href="fileUrl(file.id, true)" class="inline-flex items-center gap-1 rounded-md bg-elevated px-2 py-0.5"><UIcon name="i-lucide-paperclip" class="size-3.5 text-muted" />{{ file.filename }}</a>
                </template>
              </span>
              <span v-else-if="field.type === 'text' && field.multiline" class="whitespace-pre-line">{{ row.values[field.id] }}</span>
              <template v-else>
                {{ text(field, row.values[field.id]) }}
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <button v-if="database.rows.length > limit" type="button" class="cursor-pointer px-2 py-2 text-sm text-primary" @click="limit += PAGE">
      {{ t('database.more', { n: database.rows.length - limit }) }}
    </button>
  </section>
</template>

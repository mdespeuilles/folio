<script setup lang="ts">
import { UIcon, UPopover } from '#components'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed } from 'vue'
import { useI18n } from '#imports'
import { isIsoDate, type MentionKind } from '../extensions/pages.ts'
import { useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t, locale } = useI18n()
const context = useEditorContext()
const attrs = computed(() => props.node.attrs as { kind: MentionKind, target: string | null, label: string | null })
const page = computed(() => (attrs.value.kind === 'page' && attrs.value.target ? context.page(attrs.value.target) : undefined))
const text = computed(() => {
  const { kind, target, label } = attrs.value
  if (kind === 'user') return `@${(target && context.memberName(target)) || label || ''}`
  if (kind === 'page') return page.value ? page.value.title || t('page.untitled') : label || t('editor.pageLink.missing')
  return isIsoDate(target) ? new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${target}T00:00:00Z`)) : label ?? ''
})
const setDate = (value: string) => { if (isIsoDate(value)) props.updateAttributes({ target: value, label: value }) }
</script>

<template>
  <NodeViewWrapper as="span" class="folio-mention" :data-mention="attrs.kind" :data-missing="attrs.kind === 'page' && !page ? '' : undefined">
    <a v-if="page" contenteditable="false" :href="context.pageHref(page.id)" class="text-inherit! no-underline!" @click.exact.prevent="context.openPage(page.id)"><UIcon name="i-lucide-arrow-up-right" class="mr-0.5 inline-block size-3 align-baseline" />{{ text }}</a>
    <UPopover v-else-if="attrs.kind === 'date' && editor.isEditable">
      <button type="button" contenteditable="false" class="cursor-pointer" :aria-label="t('editor.mention.changeDate', { date: text })">{{ text }}</button>
      <template #content>
        <div class="p-2">
          <input type="date" :value="attrs.target" :aria-label="t('editor.mention.date')" class="rounded-md border border-default px-2 py-1 text-sm" @change="event => setDate((event.target as HTMLInputElement).value)">
        </div>
      </template>
    </UPopover>
    <template v-else>{{ text }}</template>
  </NodeViewWrapper>
</template>

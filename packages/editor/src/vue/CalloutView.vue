<script setup lang="ts">
import { UDropdownMenu, UIcon } from '#components'
import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed } from 'vue'
import { useI18n } from '#imports'
import { CALLOUT_VARIANTS, type CalloutVariant } from '../extensions/callout.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const ICONS: Record<CalloutVariant, string> = { info: 'i-lucide-info', warning: 'i-lucide-triangle-alert', tip: 'i-lucide-lightbulb', danger: 'i-lucide-octagon-alert' }
const variant = computed(() => props.node.attrs.variant as CalloutVariant)
const items = computed(() => CALLOUT_VARIANTS.map(value => ({
  label: t(`editor.callout.${value}`), icon: ICONS[value], onSelect: () => props.updateAttributes({ variant: value }),
})))
</script>

<template>
  <NodeViewWrapper class="folio-callout" :data-variant="variant">
    <UDropdownMenu :items="items" :disabled="!editor.isEditable">
      <button
        type="button" contenteditable="false" class="mt-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-black/5"
        style="color: var(--tone)" :aria-label="t('editor.callout.change', { type: t(`editor.callout.${variant}`) })"
      >
        <UIcon :name="ICONS[variant]" class="size-[18px]" />
      </button>
    </UDropdownMenu>
    <NodeViewContent />
  </NodeViewWrapper>
</template>

<script setup lang="ts">
import { UIcon, UPopover } from '#components'
import { NodeViewContent, nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed } from 'vue'
import { PAGE_ICONS, useI18n } from '#imports'
import { CALLOUT_VARIANTS, type CalloutVariant } from '../extensions/callout.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const ICONS: Record<CalloutVariant, string> = { info: 'info', warning: 'triangle-alert', tip: 'lightbulb', danger: 'octagon-alert' }
const variant = computed(() => props.node.attrs.variant as CalloutVariant)
const icon = computed(() => props.node.attrs.icon as string | null)
const shown = computed(() => `i-lucide-${icon.value ?? ICONS[variant.value]}`)
const tone = computed(() => (props.node.attrs.blockColor ? `var(--text-${props.node.attrs.blockColor})` : undefined))
</script>

<template>
  <NodeViewWrapper
    class="folio-callout" :data-variant="variant" :data-block-color="node.attrs.blockColor" :data-block-background="node.attrs.blockBackground"
    :style="tone && { '--tone': tone }"
  >
    <UPopover :content="{ align: 'start' }">
      <button
        type="button" contenteditable="false" :disabled="!editor.isEditable"
        class="mt-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-black/5 disabled:cursor-default"
        style="color: var(--tone)" :aria-label="t('editor.callout.change', { type: t(`editor.callout.${variant}`) })"
      >
        <UIcon :name="shown" class="size-[18px]" />
      </button>
      <template #content>
        <div class="w-72 p-3">
          <p class="mb-2 text-xs font-semibold text-muted">
            {{ t('editor.callout.type') }}
          </p>
          <div role="group" :aria-label="t('editor.callout.type')" class="mb-4 grid grid-cols-2 gap-1">
            <button
              v-for="value in CALLOUT_VARIANTS" :key="value" type="button" :aria-pressed="value === variant"
              class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-elevated aria-pressed:bg-folio-50 aria-pressed:text-primary"
              @click="updateAttributes({ variant: value })"
            >
              <UIcon :name="`i-lucide-${ICONS[value]}`" class="size-4" />{{ t(`editor.callout.${value}`) }}
            </button>
          </div>
          <div class="mb-2 flex items-center justify-between text-xs">
            <span class="font-semibold text-muted">{{ t('picker.icon') }}</span>
            <button v-if="icon" type="button" class="cursor-pointer font-medium text-primary" @click="updateAttributes({ icon: null })">
              {{ t('editor.callout.defaultIcon') }}
            </button>
          </div>
          <div role="group" :aria-label="t('picker.icon')" class="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto">
            <button
              v-for="name in PAGE_ICONS" :key="name" type="button" :aria-label="name" :aria-pressed="name === icon" :title="name"
              class="flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-elevated aria-pressed:bg-folio-50 aria-pressed:text-primary"
              @click="updateAttributes({ icon: name })"
            >
              <UIcon :name="`i-lucide-${name}`" class="size-4" />
            </button>
          </div>
        </div>
      </template>
    </UPopover>
    <NodeViewContent />
  </NodeViewWrapper>
</template>

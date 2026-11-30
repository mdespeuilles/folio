<script setup lang="ts">
import { COLOR_TOKENS, type ColorToken } from '@folio/editor'

defineProps<{ text?: ColorToken | null, background?: ColorToken | null }>()
const emit = defineEmits<{ text: [color: ColorToken | null], background: [color: ColorToken | null] }>()
const { t } = useI18n()
const choices = [null, ...COLOR_TOKENS]
const name = (color: ColorToken | null) => t(`editor.colors.${color ?? 'default'}`)
</script>

<template>
  <div class="w-[220px] px-3 py-2.5 text-[12.5px]">
    <p class="mb-2 font-semibold text-muted">
      {{ t('editor.colors.text') }}
    </p>
    <div class="mb-3 grid grid-cols-5 gap-1.5">
      <button
        v-for="color in choices" :key="color ?? 'default'" type="button" :aria-label="t('editor.colors.textOf', { color: name(color) })" :aria-pressed="(text ?? null) === color"
        class="h-[30px] cursor-pointer rounded-[7px] border border-default text-sm font-bold aria-pressed:border-folio-500 aria-pressed:outline-1 aria-pressed:outline-folio-500"
        :style="{ color: color ? `var(--text-${color})` : undefined }" @mousedown.prevent @click="emit('text', color)"
      >
        A
      </button>
    </div>
    <p class="mb-2 font-semibold text-muted">
      {{ t('editor.colors.background') }}
    </p>
    <div class="grid grid-cols-5 gap-1.5">
      <button
        v-for="color in choices" :key="color ?? 'default'" type="button" :aria-label="t('editor.colors.backgroundOf', { color: name(color) })" :aria-pressed="(background ?? null) === color"
        class="h-[30px] cursor-pointer rounded-[7px] border border-default aria-pressed:border-folio-500 aria-pressed:outline-1 aria-pressed:outline-folio-500"
        :style="{ background: color ? `var(--bg-${color})` : undefined }" @mousedown.prevent @click="emit('background', color)"
      />
    </div>
  </div>
</template>

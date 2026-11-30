<script setup lang="ts">
defineProps<{ icon: string, color: string }>()
const emit = defineEmits<{ update: [patch: { icon?: string, color?: string }] }>()
const { t } = useI18n()
</script>

<template>
  <div class="w-72 p-3">
    <p id="picker-color" class="mb-2 text-xs font-semibold text-muted">
      {{ t('picker.color') }}
    </p>
    <div role="group" aria-labelledby="picker-color" class="mb-4 flex flex-wrap gap-1.5">
      <button
        v-for="(hex, name) in PAGE_COLORS" :key="name" type="button" :aria-label="t(`picker.colors.${name}`)" :aria-pressed="name === color"
        class="size-6 cursor-pointer rounded-md outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-ink-900" :style="{ background: hex }"
        @click="emit('update', { color: name })"
      />
    </div>
    <p id="picker-icon" class="mb-2 text-xs font-semibold text-muted">
      {{ t('picker.icon') }}
    </p>
    <div role="group" aria-labelledby="picker-icon" class="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto">
      <button
        v-for="name in PAGE_ICONS" :key="name" type="button" :aria-label="name" :aria-pressed="name === icon" :title="name"
        class="flex size-8 cursor-pointer items-center justify-center rounded-md hover:bg-elevated aria-pressed:bg-folio-50 aria-pressed:text-primary"
        @click="emit('update', { icon: name })"
      >
        <UIcon :name="`i-lucide-${name}`" class="size-4" />
      </button>
    </div>
  </div>
</template>

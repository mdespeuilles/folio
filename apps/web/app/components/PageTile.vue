<script setup lang="ts">
const props = withDefaults(defineProps<{ icon: string, color: string, size?: 'xs' | 'sm' | 'md' | 'lg' }>(), { size: 'sm' })
const hex = computed(() => PAGE_COLORS[props.color as PageColor] ?? PAGE_COLORS.sky)
const name = computed(() => `i-lucide-${PAGE_ICON_NAMES.includes(props.icon) ? props.icon : 'file-text'}`)
const box = { xs: 'size-4 rounded-[5px]', sm: 'size-5 rounded-md', md: 'size-8 rounded-lg', lg: 'size-14 rounded-[14px]' }
const glyph = { xs: 'size-2.5', sm: 'size-[13px]', md: 'size-4.5', lg: 'size-7' }
</script>

<template>
  <span
    aria-hidden="true" class="inline-flex shrink-0 items-center justify-center text-white" :class="box[size]"
    :style="{ background: hex, boxShadow: size === 'lg' ? `0 6px 16px ${hex}47` : undefined }"
  >
    <UIcon :name="name" :class="glyph[size]" />
  </span>
</template>

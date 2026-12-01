<script setup lang="ts">
import type { FieldOption } from '@folio/db/model'

defineProps<{ option: FieldOption }>()
</script>

<template>
  <span class="inline-flex max-w-full items-center gap-1.5 rounded-[7px] px-2.5 py-0.5 text-[13px] font-medium" :style="{ background: `var(--bg-${option.color})`, color: `var(--text-${option.color})` }">
    <span aria-hidden="true" class="size-[7px] shrink-0 rounded-full bg-current" /><span class="truncate">{{ option.name }}</span>
  </span>
</template>

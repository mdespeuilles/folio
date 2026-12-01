<script setup lang="ts">
const { t } = useI18n()
</script>

<template>
  <span class="flex items-center gap-2 text-[12.5px] text-toned">
    <span aria-hidden="true" class="flex size-[18px] items-center justify-center rounded-[5px] bg-folio-600 text-[10px] font-bold text-white">{{ t('public.initial') }}</span>{{ t('public.publishedWith') }}
  </span>
</template>

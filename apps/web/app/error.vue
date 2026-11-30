<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const { t } = useI18n()
const missing = computed(() => props.error.statusCode === 404)
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center gap-4 bg-muted p-6 text-center">
    <h1 class="text-2xl font-bold">
      {{ missing ? t('error.notFoundTitle') : t('error.genericTitle') }}
    </h1>
    <p class="text-muted">
      {{ missing ? t('error.notFoundText') : t('error.genericText') }}
    </p>
    <UButton size="lg" @click="clearError({ redirect: '/' })">
      {{ t('error.backHome') }}
    </UButton>
  </main>
</template>

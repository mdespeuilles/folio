<script setup lang="ts">
const { locale, change } = useAppLocale()
const { t } = useI18n()
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center gap-6 bg-muted px-4 py-12">
    <div class="w-full max-w-[400px] rounded-2xl border border-default bg-default px-8 py-9 shadow-[0_8px_24px_rgba(20,20,40,0.06)]">
      <slot />
    </div>
    <div role="group" :aria-label="t('locale.label')" class="flex gap-1">
      <UButton
        v-for="code in (['fr', 'en'] as const)" :key="code" size="sm" color="neutral"
        :variant="locale === code ? 'soft' : 'ghost'" :aria-pressed="locale === code" :lang="code" @click="change(code)"
      >
        {{ t(`locale.${code}`) }}
      </UButton>
    </div>
  </main>
</template>

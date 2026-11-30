<script setup lang="ts">
import { en, fr } from '@nuxt/ui/locale'

const { locale } = useI18n()
useHead({ htmlAttrs: { lang: locale } })
</script>

<template>
  <UApp :locale="locale === 'en' ? en : fr">
    <NuxtLoadingIndicator color="#00B5FF" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>

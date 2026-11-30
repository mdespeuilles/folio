<script setup lang="ts">
// Signed-in users are redirected to their team by the global middleware.
const { t } = useI18n()
const { logout } = useMe()
definePageMeta({ layout: 'auth' })
</script>

<template>
  <div class="flex flex-col gap-4">
    <h1 class="text-xl font-bold">
      {{ t('team.none') }}
    </h1>
    <UButton color="neutral" variant="outline" @click="logout">
      {{ t('auth.logout') }}
    </UButton>
  </div>
</template>

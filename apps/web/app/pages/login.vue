<script setup lang="ts">
definePageMeta({ layout: 'auth' })
const { t } = useI18n()
const { message } = useApiError()
const { fetch: refreshSession } = useUserSession()
const { load } = useMe()
const { change } = useAppLocale()
const route = useRoute()
const { data: config } = await useFetch('/api/auth/config')

const state = reactive({ email: '', password: '' })
const error = ref('')
const pending = ref(false)

async function submit() {
  error.value = ''
  pending.value = true
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: state })
    await refreshSession()
    const { user } = await load(true)
    await change(user.locale, false)
    await navigateTo(safeRedirect(route.query.redirect))
  }
  catch (e) { error.value = message(e) }
  finally { pending.value = false }
}
useHead({ title: () => t('auth.login') })
</script>

<template>
  <form class="flex flex-col gap-5" @submit.prevent="submit">
    <h1 class="text-[22px] font-bold tracking-tight">
      {{ t('auth.loginTitle') }}
    </h1>
    <UFormField :label="t('auth.email')" name="email">
      <UInput v-model="state.email" type="email" autocomplete="email" required autofocus size="xl" class="w-full" />
    </UFormField>
    <UFormField :label="t('auth.password')" name="password">
      <UInput v-model="state.password" type="password" autocomplete="current-password" required size="xl" class="w-full" />
    </UFormField>
    <UAlert v-if="error" color="error" variant="soft" :description="error" role="alert" />
    <UButton type="submit" size="xl" block :loading="pending">
      {{ t('auth.login') }}
    </UButton>
    <p v-if="config?.registrationEnabled" class="text-sm text-muted">
      {{ t('auth.noAccount') }}
      <NuxtLink to="/register" class="font-medium text-primary hover:underline">
        {{ t('auth.register') }}
      </NuxtLink>
    </p>
  </form>
</template>

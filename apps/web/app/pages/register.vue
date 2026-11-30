<script setup lang="ts">
definePageMeta({ layout: 'auth' })
const { t, locale } = useI18n()
const { message } = useApiError()
const { fetch: refreshSession } = useUserSession()
const { load } = useMe()
const { data: config } = await useFetch('/api/auth/config')

const state = reactive({ name: '', email: '', password: '' })
const error = ref('')
const pending = ref(false)

async function submit() {
  error.value = ''
  pending.value = true
  try {
    await $fetch('/api/auth/register', {
      method: 'POST',
      body: { ...state, locale: locale.value, teamName: t('team.personalName', { name: state.name.trim() }).slice(0, 80) },
    })
    await refreshSession()
    await load(true)
    await navigateTo('/')
  }
  catch (e) { error.value = message(e) }
  finally { pending.value = false }
}
useHead({ title: () => t('auth.register') })
</script>

<template>
  <div v-if="!config?.registrationEnabled" class="flex flex-col gap-4">
    <h1 class="text-[22px] font-bold tracking-tight">
      {{ t('errors.registration_closed') }}
    </h1>
    <UButton to="/login" size="xl" block>
      {{ t('auth.login') }}
    </UButton>
  </div>
  <form v-else class="flex flex-col gap-5" @submit.prevent="submit">
    <h1 class="text-[22px] font-bold tracking-tight">
      {{ t('auth.registerTitle') }}
    </h1>
    <UFormField :label="t('auth.name')" name="name">
      <UInput v-model="state.name" autocomplete="name" required maxlength="60" autofocus size="xl" class="w-full" />
    </UFormField>
    <UFormField :label="t('auth.email')" name="email">
      <UInput v-model="state.email" type="email" autocomplete="email" required size="xl" class="w-full" />
    </UFormField>
    <UFormField :label="t('auth.password')" name="password" :help="t('auth.passwordHelp', { n: MIN_PASSWORD_LENGTH })">
      <UInput v-model="state.password" type="password" autocomplete="new-password" required :minlength="MIN_PASSWORD_LENGTH" size="xl" class="w-full" />
    </UFormField>
    <UAlert v-if="error" color="error" variant="soft" :description="error" role="alert" />
    <UButton type="submit" size="xl" block :loading="pending">
      {{ t('auth.register') }}
    </UButton>
    <p class="text-sm text-muted">
      {{ t('auth.hasAccount') }}
      <NuxtLink to="/login" class="font-medium text-primary hover:underline">
        {{ t('auth.login') }}
      </NuxtLink>
    </p>
  </form>
</template>

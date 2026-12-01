<script setup lang="ts">
const props = defineProps<{ slug: string, title: string, author: string | null, noindex: boolean }>()
const emit = defineEmits<{ unlocked: [] }>()
const { t } = useI18n()
const { message } = useApiError()
const password = ref('')
const error = ref('')
const pending = ref(false)

async function submit() {
  if (pending.value) return
  pending.value = true
  error.value = ''
  try {
    await $fetch(`/api/p/${props.slug}/unlock`, { method: 'POST', body: { password: password.value } })
    emit('unlocked')
  }
  catch (e) {
    error.value = message(e)
    password.value = ''
  }
  pending.value = false
}
</script>

<template>
  <main class="flex min-h-screen flex-col items-center justify-center gap-7 bg-muted px-4 py-12">
    <form class="flex w-full max-w-[400px] flex-col gap-5 rounded-2xl border border-default bg-default px-8 py-9 shadow-[0_8px_24px_rgba(20,20,40,0.06)]" @submit.prevent="submit">
      <span aria-hidden="true" class="flex size-12 items-center justify-center rounded-xl bg-folio-50 text-folio-500"><UIcon name="i-lucide-lock" class="size-[22px]" /></span>
      <div class="flex flex-col gap-1.5">
        <h1 class="text-[22px] font-bold tracking-[-0.01em]">
          {{ t('public.lockedTitle') }}
        </h1>
        <p class="text-sm leading-relaxed text-muted">
          {{ author ? t('public.lockedBy', { title: title || t('page.untitled'), author }) : t('public.locked', { title: title || t('page.untitled') }) }}
        </p>
      </div>
      <UFormField :label="t('auth.password')" :error="error || undefined">
        <UInput v-model="password" type="password" size="lg" required maxlength="200" autocomplete="off" autofocus class="w-full" />
      </UFormField>
      <UButton type="submit" size="xl" block :loading="pending">
        {{ t('public.unlock') }}
      </UButton>
      <p v-if="noindex" class="flex items-center gap-2 text-[12.5px] text-muted">
        <UIcon name="i-lucide-eye-off" class="size-3.5 shrink-0" />{{ t('public.notIndexed') }}
      </p>
    </form>
    <PublicMark />
  </main>
</template>

<script setup lang="ts">
interface Request { name: string, host: string, local: boolean, mayWrite: boolean }
definePageMeta({ layout: 'auth' })
const { t } = useI18n()
const { message } = useApiError()
const { me, load } = useMe()
const route = useRoute()
await load()
const { data, error: refused } = await useFetch<Request | { redirect: string }>('/api/oauth/request', { query: route.query })
const request = computed(() => (data.value && 'name' in data.value ? data.value : null))
// Guests have no team-wide access to give.
const teams = computed(() => (me.value?.teams ?? []).filter(team => team.role !== 'guest'))
const team = ref(teams.value.find(item => item.slug === me.value?.activeTeam)?.slug ?? teams.value[0]?.slug)
const access = ref<'read' | 'write'>('read')
const error = ref('')
const pending = ref(false)
const done = ref(false)

const leave = (url: string) => {
  done.value = true
  window.location.assign(url)
}
onMounted(() => { if (data.value && 'redirect' in data.value) leave(data.value.redirect) })

async function answer(allow: boolean) {
  if (pending.value) return
  error.value = ''
  pending.value = true
  try {
    const { redirect } = await $fetch<{ redirect: string }>('/api/oauth/consent', {
      method: 'POST', body: { request: route.query, allow, team: team.value, write: access.value === 'write' },
    })
    leave(redirect)
  }
  catch (e) { error.value = message(e) }
  pending.value = false
}
useHead({ title: () => t('connect.pageTitle') })
</script>

<template>
  <div v-if="done" class="flex flex-col gap-3" role="status">
    <h1 class="text-[22px] font-bold tracking-tight">
      {{ t('connect.doneTitle') }}
    </h1>
    <p class="text-sm text-muted">
      {{ t('connect.doneHelp') }}
    </p>
  </div>
  <div v-else-if="refused || !request" class="flex flex-col gap-4">
    <h1 class="text-[22px] font-bold tracking-tight">
      {{ t('connect.refusedTitle') }}
    </h1>
    <p v-if="refused" class="text-sm text-muted" role="alert">
      {{ message(refused) }}
    </p>
    <UButton to="/" size="xl" block color="neutral" variant="outline">
      {{ t('connect.backToFolio') }}
    </UButton>
  </div>
  <form v-else class="flex flex-col gap-5" @submit.prevent="answer(true)">
    <div class="flex flex-col gap-2">
      <h1 class="text-[22px] font-bold tracking-tight wrap-anywhere">
        {{ t('connect.title', { name: request.name }) }}
      </h1>
      <p class="text-sm text-muted">
        {{ t('connect.account', { email: me?.user.email }) }}
      </p>
    </div>
    <p class="flex items-start gap-2 rounded-lg bg-muted p-3 text-[13px] text-toned">
      <UIcon :name="request.local ? 'i-lucide-monitor' : 'i-lucide-globe'" class="mt-0.5 size-4 shrink-0" />
      <span class="wrap-anywhere">{{ request.local ? t('connect.local') : t('connect.site', { host: request.host }) }}</span>
    </p>
    <p v-if="!teams.length" class="text-sm" role="alert">
      {{ t('team.none') }}
    </p>
    <template v-else>
      <UFormField :label="t('connect.team')" :help="t('connect.teamHelp')">
        <USelect v-model="team" :items="teams.map(item => ({ label: item.name, value: item.slug }))" size="xl" class="w-full" />
      </UFormField>
      <URadioGroup
        v-model="access" :legend="t('connect.access')" :items="[
          { label: t('connect.read'), description: t('connect.readHelp'), value: 'read' },
          ...(request.mayWrite ? [{ label: t('connect.write'), description: t('connect.writeHelp'), value: 'write' }] : []),
        ]"
      />
    </template>
    <UAlert v-if="error" color="error" variant="soft" :description="error" role="alert" />
    <div class="flex gap-2">
      <UButton type="button" size="xl" block color="neutral" variant="outline" :disabled="pending" @click="answer(false)">
        {{ t('connect.deny') }}
      </UButton>
      <UButton type="submit" size="xl" block :loading="pending" :disabled="!team">
        {{ t('connect.allow') }}
      </UButton>
    </div>
    <p class="text-[13px] text-muted">
      {{ t('connect.revokeHelp') }}
    </p>
  </form>
</template>

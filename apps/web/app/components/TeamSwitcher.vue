<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const { me, load, logout } = useMe()
const { slug } = usePages()
const { locale, change } = useAppLocale()
const { show } = useApiError()

const current = computed(() => me.value?.teams.find(team => team.slug === slug.value))
const createOpen = ref(false)
const tokensOpen = ref(false)
const name = ref('')
const pending = ref(false)

const items = computed<DropdownMenuItem[][]>(() => [
  [{ type: 'label', label: me.value?.user.email }],
  (me.value?.teams ?? []).map(team => ({
    label: team.name, team, slot: 'team' as const, type: 'checkbox' as const, checked: team.slug === slug.value, onSelect: () => navigateTo(`/t/${team.slug}`),
  })),
  ...(current.value && current.value.role !== 'guest' ? [[{ label: t('tokens.title'), icon: 'i-lucide-plug', onSelect: () => { tokensOpen.value = true } }]] : []),
  [{ label: t('team.create'), icon: 'i-lucide-plus', onSelect: () => { createOpen.value = true } }],
  [{
    label: t('locale.label'), icon: 'i-lucide-languages',
    children: (['fr', 'en'] as const).map(code => ({
      label: t(`locale.${code}`), type: 'checkbox' as const, checked: locale.value === code, onSelect: () => change(code),
    })),
  }],
  [{ label: t('auth.logout'), icon: 'i-lucide-log-out', onSelect: () => { logout() } }],
])

async function create() {
  pending.value = true
  try {
    const colors = PAGE_COLOR_NAMES
    const team = await $fetch<TeamItem>('/api/teams', { method: 'POST', body: { name: name.value, color: colors[(me.value?.teams.length ?? 0) % colors.length] } })
    await load(true)
    createOpen.value = false
    name.value = ''
    await navigateTo(`/t/${team.slug}`)
  }
  catch (e) { show(e) }
  finally { pending.value = false }
}
</script>

<template>
  <div>
    <UDropdownMenu :items="items" :content="{ align: 'start' }" :ui="{ content: 'w-64' }">
      <button type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-elevated" :aria-label="t('team.switch', { name: current?.name ?? '' })">
        <PageTile :icon="current?.icon ?? 'users'" :color="current?.color ?? 'sky'" size="sm" class="size-[26px]!" />
        <span class="min-w-0 flex-1 truncate text-left text-[15px] font-bold">{{ current?.name }}</span>
        <UIcon name="i-lucide-chevrons-up-down" class="size-4 text-muted" />
      </button>
      <template #team-leading="{ item }">
        <PageTile :icon="(item as any).team.icon" :color="(item as any).team.color" />
      </template>
    </UDropdownMenu>
    <TokensModal v-model:open="tokensOpen" :can-manage="['owner', 'admin'].includes(current?.role ?? '')" />
    <UModal v-model:open="createOpen" :title="t('team.create')" :description="t('team.createHelp')">
      <template #body>
        <form class="flex flex-col gap-4" @submit.prevent="create">
          <UFormField :label="t('team.name')" name="name">
            <UInput v-model="name" required maxlength="80" autofocus size="lg" class="w-full" />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="createOpen = false">
              {{ t('common.cancel') }}
            </UButton>
            <UButton type="submit" :loading="pending" :disabled="!name.trim()">
              {{ t('common.create') }}
            </UButton>
          </div>
        </form>
      </template>
    </UModal>
  </div>
</template>

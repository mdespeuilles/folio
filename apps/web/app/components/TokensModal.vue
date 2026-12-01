<script setup lang="ts">
interface TokenItem { id: string, name: string, hint: string, scopes: string[], owner: string, lastUsedAt: string | null, createdAt: string }
const open = defineModel<boolean>('open', { required: true })
const { t, locale } = useI18n()
const { slug } = usePages()
const { show } = useApiError()
const toast = useToast()
const tokens = ref<TokenItem[]>()
const name = ref('')
const write = ref(false)
const pending = ref(false)
/** Shown once: the server only keeps its hash. */
const created = ref('')
const revoking = ref<TokenItem | null>(null)
const revokeOpen = computed({ get: () => !!revoking.value, set: (value) => { if (!value) revoking.value = null } })
const url = computed(() => `/api/t/${slug.value}/tokens`)
const endpoint = computed(() => (import.meta.client ? `${window.location.origin}/mcp` : ''))
const command = computed(() => `claude mcp add --transport http folio ${endpoint.value} --header "Authorization: Bearer ${created.value}"`)
const date = (value: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

async function load() {
  try { tokens.value = await $fetch<TokenItem[]>(url.value) }
  catch (e) {
    open.value = false
    show(e)
  }
}
watch(open, (value) => {
  created.value = ''
  name.value = ''
  write.value = false
  if (value) load()
})
async function create() {
  if (pending.value) return
  pending.value = true
  try {
    created.value = (await $fetch<{ token: string }>(url.value, { method: 'POST', body: { name: name.value, write: write.value } })).token
    name.value = ''
    await load()
  }
  catch (e) { show(e) }
  pending.value = false
}
async function revoke(token: TokenItem) {
  try {
    await $fetch(`${url.value}/${token.id}`, { method: 'DELETE' })
    created.value = ''
    await load()
  }
  catch (e) { show(e) }
}
async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast.add({ title: t('editor.code.copied'), icon: 'i-lucide-check', color: 'success' })
}
</script>

<template>
  <UModal v-model:open="open" :title="t('tokens.title')" :description="t('tokens.help')" :ui="{ content: 'max-w-2xl', body: 'flex flex-col gap-5 text-sm' }">
    <template #body>
      <div class="flex items-center gap-2">
        <span class="shrink-0 text-muted">{{ t('tokens.endpoint') }}</span><UInput :model-value="endpoint" readonly class="flex-1" :aria-label="t('tokens.endpoint')" /><UButton color="neutral" variant="outline" @click="copy(endpoint)">
          {{ t('editor.code.copy') }}
        </UButton>
      </div>
      <form class="flex flex-col gap-3 rounded-xl border border-default p-4" @submit.prevent="create">
        <UFormField :label="t('tokens.name')">
          <UInput v-model="name" required maxlength="100" class="w-full" :placeholder="t('tokens.namePlaceholder')" />
        </UFormField>
        <UCheckbox v-model="write" :label="t('tokens.write')" :description="t('tokens.writeHelp')" />
        <UButton type="submit" class="self-end" :loading="pending" :disabled="!name.trim()">
          {{ t('tokens.create') }}
        </UButton>
      </form>
      <div v-if="created" role="status" class="flex flex-col gap-2 rounded-xl bg-mint-50 p-4">
        <p class="font-medium text-mint-600">
          {{ t('tokens.created') }}
        </p>
        <div class="flex gap-2">
          <UInput :model-value="created" readonly class="flex-1 font-mono" :aria-label="t('tokens.token')" @focus="($event.target as HTMLInputElement).select()" /><UButton color="neutral" @click="copy(created)">
            {{ t('editor.code.copy') }}
          </UButton>
        </div>
        <p class="mt-1 text-[13px] text-toned">
          {{ t('tokens.command') }}
        </p>
        <div class="flex items-start gap-2">
          <code class="min-w-0 flex-1 overflow-x-auto rounded-md bg-default p-2 font-mono text-xs whitespace-pre">{{ command }}</code><UButton color="neutral" variant="outline" size="sm" :aria-label="t('tokens.copyCommand')" icon="i-lucide-copy" @click="copy(command)" />
        </div>
      </div>
      <ul v-if="tokens?.length" class="flex flex-col divide-y divide-default" :aria-label="t('tokens.list')">
        <li v-for="token in tokens" :key="token.id" class="flex items-center gap-3 py-2.5">
          <UIcon name="i-lucide-key-round" class="size-4 shrink-0 text-muted" />
          <div class="flex min-w-0 flex-1 flex-col">
            <span class="truncate font-medium">{{ token.name }}</span>
            <span class="truncate text-[12.5px] text-muted">{{ t(token.scopes.includes('write') ? 'tokens.readWrite' : 'tokens.readOnly', { hint: token.hint, owner: token.owner }) }}</span>
            <span class="truncate text-[12.5px] text-muted">{{ token.lastUsedAt ? t('tokens.lastUsed', { date: date(token.lastUsedAt) }) : t('tokens.neverUsed') }}</span>
          </div>
          <UButton size="sm" color="error" variant="ghost" :aria-label="t('tokens.revokeOf', { name: token.name })" @click="revoking = token">
            {{ t('share.revokeAction') }}
          </UButton>
        </li>
      </ul>
      <p v-else-if="tokens" class="text-muted">
        {{ t('tokens.none') }}
      </p>
      <ConfirmModal v-model:open="revokeOpen" :title="t('tokens.revokeTitle', { name: revoking?.name ?? '' })" :description="t('tokens.revokeHelp')" :action="t('share.revokeAction')" @confirm="revoking && revoke(revoking)" />
    </template>
  </UModal>
</template>

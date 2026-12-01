<script setup lang="ts">
const props = defineProps<{ pageId: string }>()
const open = defineModel<boolean>('open', { required: true })
const state = defineModel<ShareInfo | null>('state', { required: true })
const { t, locale } = useI18n()
const { slug } = usePages()
const { show } = useApiError()
const toast = useToast()
const url = computed(() => `/api/t/${slug.value}/pages/${props.pageId}/share`)
const share = computed(() => (state.value?.share?.enabled ? state.value.share : null))
const canManage = computed(() => state.value?.canManage ?? false)
const link = computed(() => (share.value ? `${window.location.origin}/p/${share.value.slug}` : ''))
const busy = ref(false)

async function save(body: { enabled?: boolean, includeChildren?: boolean, noindex?: boolean, expiresAt?: string | null, password?: string | null }) {
  if (busy.value || !state.value) return false
  busy.value = true
  try {
    const saved = await $fetch<ShareItem>(url.value, { method: 'PUT', body })
    state.value = { ...state.value, share: saved }
    return true
  }
  catch (e) {
    show(e)
    return false
  }
  finally { busy.value = false }
}
async function copy() {
  await navigator.clipboard.writeText(link.value)
  toast.add({ title: t('editor.block.linkCopied'), icon: 'i-lucide-check', color: 'success' })
}

const protecting = ref(false)
const password = ref('')
const visible = ref(false)
watch(open, () => { protecting.value = false; password.value = ''; visible.value = false })
const protectedOn = computed(() => protecting.value || !!share.value?.hasPassword)
async function toggleProtection(on: boolean) {
  password.value = ''
  visible.value = false
  protecting.value = on
  if (!on && share.value?.hasPassword) await save({ password: null })
}
function generate() {
  // 56 letters and digits that are not mistaken for each other; larger values are skipped so that each is as likely.
  const letters = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let value = ''
  while (value.length < 16) for (const byte of crypto.getRandomValues(new Uint8Array(32))) if (byte < 224 && value.length < 16) value += letters[byte % 56]
  password.value = value
  visible.value = true
}
async function savePassword() {
  if (!await save({ password: password.value })) return
  protecting.value = false
  toast.add({ title: t('share.passwordSaved'), icon: 'i-lucide-check', color: 'success' })
}

const expiry = computed(() => (share.value?.expiresAt ? 'keep' : 'never'))
const expiryDate = computed(() => (share.value?.expiresAt ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(share.value.expiresAt)) : ''))
const expired = computed(() => !!share.value?.expiresAt && new Date(share.value.expiresAt).getTime() < Date.now())
function setExpiry(value: string) {
  if (value === 'keep') return
  save({ expiresAt: value === 'never' ? null : new Date(Date.now() + Number(value) * 86_400_000).toISOString() })
}

const revokeOpen = ref(false)
async function revoke() {
  try {
    await $fetch(url.value, { method: 'DELETE' })
    if (state.value) state.value = { ...state.value, share: null }
    toast.add({ title: t('share.revoked'), icon: 'i-lucide-check', color: 'success' })
  }
  catch (e) { show(e) }
}
</script>

<template>
  <UModal v-model:open="open" :title="t('share.title')" :description="t('share.help')" :ui="{ content: 'max-w-[520px]', description: 'sr-only', body: 'flex flex-col gap-4.5 text-sm', footer: 'bg-muted' }">
    <template #body>
      <p v-if="state?.inheritedFrom.length" class="flex items-center gap-2 rounded-lg bg-(--bg-yellow) px-3 py-2 text-[13px] text-(--text-yellow)">
        <UIcon name="i-lucide-globe" class="size-4 shrink-0" />{{ t('share.inherited', { title: state.inheritedFrom[0]!.title || t('page.untitled') }) }}
      </p>
      <div class="flex items-center gap-3.5">
        <span aria-hidden="true" class="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-mint-50 text-mint-600"><UIcon name="i-lucide-globe" class="size-5" /></span>
        <div class="flex flex-1 flex-col">
          <span id="share-publish" class="font-semibold">{{ t('share.publish') }}</span><span class="text-[13px] text-muted">{{ t('share.publishHelp') }}</span>
        </div>
        <USwitch :model-value="!!share" :disabled="!canManage || busy" aria-labelledby="share-publish" @update:model-value="value => save({ enabled: value })" />
      </div>
      <p v-if="!canManage" class="text-[13px] text-muted">
        {{ t('share.adminsOnly') }}
      </p>
      <template v-if="share">
        <div class="flex gap-2">
          <UInput :model-value="link" readonly class="flex-1" :aria-label="t('share.link')" @focus="($event.target as HTMLInputElement).select()" />
          <UButton color="neutral" @click="copy">
            {{ t('editor.code.copy') }}
          </UButton>
        </div>
        <p v-if="expired" role="alert" class="text-[13px] text-error">
          {{ t('share.expired') }}
        </p>
        <div class="flex flex-col divide-y divide-default rounded-xl border border-default">
          <div class="flex items-center gap-3 px-4 py-3.5">
            <div class="flex flex-1 flex-col">
              <span id="share-noindex" class="font-medium">{{ t('share.noindex') }}</span><span class="text-[12.5px] text-muted">{{ t('share.noindexHelp') }}</span>
            </div>
            <USwitch :model-value="share.noindex" :disabled="!canManage || busy" aria-labelledby="share-noindex" @update:model-value="value => save({ noindex: value })" />
          </div>
          <div class="flex flex-col gap-2.5 px-4 py-3.5">
            <div class="flex items-center gap-3">
              <div class="flex flex-1 flex-col">
                <span id="share-password" class="font-medium">{{ t('share.password') }}</span><span class="text-[12.5px] text-muted">{{ t('share.passwordHelp') }}</span>
              </div>
              <USwitch :model-value="protectedOn" :disabled="!canManage || busy" aria-labelledby="share-password" @update:model-value="toggleProtection" />
            </div>
            <form v-if="protectedOn && canManage" class="flex gap-2" @submit.prevent="savePassword">
              <UInput
                v-model="password" :type="visible ? 'text' : 'password'" class="flex-1" autocomplete="new-password" :minlength="MIN_SHARE_PASSWORD_LENGTH" maxlength="200" required
                :placeholder="share.hasPassword ? t('share.passwordChange') : t('share.passwordNew', { n: MIN_SHARE_PASSWORD_LENGTH })" :aria-label="t('auth.password')"
              >
                <template #trailing>
                  <UButton size="xs" variant="link" @click="generate">
                    {{ t('share.generate') }}
                  </UButton>
                </template>
              </UInput>
              <UButton type="submit" :loading="busy" :disabled="password.length < MIN_SHARE_PASSWORD_LENGTH">
                {{ t('common.apply') }}
              </UButton>
            </form>
            <p v-if="protecting && !share.hasPassword" class="text-[12.5px] text-(--text-yellow)">
              {{ t('share.notProtectedYet') }}
            </p>
          </div>
          <div class="flex items-center gap-3 px-4 py-3.5">
            <div class="flex flex-1 flex-col">
              <span id="share-children" class="font-medium">{{ t('share.children') }}</span><span class="text-[12.5px] text-muted">{{ t('share.childrenHelp') }}</span>
            </div>
            <USwitch :model-value="share.includeChildren" :disabled="!canManage || busy" aria-labelledby="share-children" @update:model-value="value => save({ includeChildren: value })" />
          </div>
          <label class="flex items-center gap-3 px-4 py-3.5"><span class="flex flex-1 flex-col"><span class="font-medium">{{ t('share.expiry') }}</span><span v-if="expiryDate" class="text-[12.5px] text-muted">{{ expiryDate }}</span></span>
            <select class="database-select" :value="expiry" :disabled="!canManage || busy" :aria-label="t('share.expiry')" @change="setExpiry(($event.target as HTMLSelectElement).value)">
              <option value="never">{{ t('share.never') }}</option>
              <option v-if="expiry === 'keep'" value="keep">{{ expiryDate }}</option>
              <option v-for="days in [1, 7, 30, 90]" :key="days" :value="days">{{ t('share.inDays', { n: days }, days) }}</option>
            </select></label>
        </div>
      </template>
      <ConfirmModal v-model:open="revokeOpen" :title="t('share.revokeTitle')" :description="t('share.revokeHelp')" :action="t('share.revokeAction')" @confirm="revoke" />
    </template>
    <template v-if="share" #footer>
      <div class="flex w-full items-center justify-between">
        <UButton v-if="canManage" color="error" variant="ghost" @click="revokeOpen = true">
          {{ t('share.revoke') }}
        </UButton>
        <UButton :to="link" target="_blank" color="neutral" variant="outline" class="ml-auto">
          {{ t('share.view') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

export function useAppLocale() {
  const { locale, setLocale } = useI18n()
  const cookie = useCookie<'fr' | 'en' | null>('folio-locale', { maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
  const { loggedIn } = useUserSession()

  async function change(next: 'fr' | 'en', persist = true) {
    cookie.value = next
    await setLocale(next)
    if (persist && loggedIn.value) await $fetch('/api/me', { method: 'PATCH', body: { locale: next } }).catch(() => {})
  }
  return { locale, change }
}

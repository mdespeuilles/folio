/** Translates API error codes (`errors.<code>`) and shows them. */
export function useApiError() {
  const { t, te } = useI18n()
  const toast = useToast()

  const message = (error: unknown): string => {
    const e = error as { data?: { data?: { code?: string } }, statusCode?: number }
    const code = e?.data?.data?.code
    if (code && te(`errors.${code}`)) return t(`errors.${code}`)
    return t(e?.statusCode ? 'errors.generic' : 'errors.network')
  }
  const show = (error: unknown) => {
    toast.add({ title: message(error), color: 'error', icon: 'i-lucide-circle-alert' })
  }
  return { message, show }
}

/** Applies the saved language before the first render. */
export default defineNuxtPlugin(async (nuxtApp) => {
  const saved = useCookie<'fr' | 'en' | null>('folio-locale').value
  if (saved === 'fr' || saved === 'en') await nuxtApp.$i18n.setLocale(saved)
})

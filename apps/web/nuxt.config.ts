export default defineNuxtConfig({
  modules: ['@nuxt/ui', '@nuxtjs/i18n', 'nuxt-auth-utils'],
  devtools: { enabled: false },
  compatibilityDate: '2026-11-01',
  css: ['~/assets/css/main.css'],
  ui: { colorMode: false },
  // Icons come from the local package, never from a remote API.
  icon: { serverBundle: { collections: ['lucide'] }, fallbackToApi: false, clientBundle: { scan: true } },
  fonts: {
    families: [
      { name: 'Inter', weights: [400, 500, 600, 700] },
      { name: 'JetBrains Mono', weights: [400, 500] },
    ],
  },
  i18n: {
    strategy: 'no_prefix',
    defaultLocale: 'fr',
    locales: [
      { code: 'fr', language: 'fr-FR', name: 'Français', file: 'fr.json' },
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
    ],
    // The choice lives in our own cookie (plugins/locale.ts): French unless the user decides otherwise.
    detectBrowserLanguage: false,
  },
  runtimeConfig: {
    registrationEnabled: true,
    session: { name: 'folio-session', maxAge: 60 * 60 * 24 * 30, cookie: { sameSite: 'lax', secure: true } },
    public: { collabUrl: '' },
  },
  app: { head: { title: 'Folio', meta: [{ name: 'robots', content: 'noindex, nofollow' }, { name: 'viewport', content: 'width=device-width, initial-scale=1' }] } },
  build: { transpile: ['@folio/editor'] },
  routeRules: {
    // The consent cannot be shown inside another site, and its address (which names the program) stays here.
    '/oauth/authorize': { headers: { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': 'frame-ancestors \'none\'', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' } },
  },
  nitro: {
    externals: { inline: [/@folio\//, /packages\/(db|storage|editor)\//] },
    esbuild: { options: { target: 'node24' } },
  },
  vite: {
    resolve: { dedupe: ['yjs', 'y-protocols', 'vue', '@tiptap/core', '@tiptap/pm', '@tiptap/vue-3', '@tiptap/y-tiptap'] },
  },
  typescript: { strict: true, tsConfig: { compilerOptions: { noUncheckedIndexedAccess: true, allowImportingTsExtensions: true } } },
})

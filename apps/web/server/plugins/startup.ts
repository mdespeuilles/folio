export default defineNitroPlugin(async (nitro) => {
  useCollabSecret()
  await useDatabase().assertRestrictedRole().catch((error) => {
    console.error('[web] startup check failed:', error.message)
    if (!import.meta.dev) process.exit(1)
  })
  nitro.hooks.hook('close', () => useDatabase().close())
})

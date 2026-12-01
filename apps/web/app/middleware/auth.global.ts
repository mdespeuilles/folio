export default defineNuxtRouteMiddleware(async (to) => {
  // Public pages know nothing about the account of the visitor.
  if (to.path.startsWith('/p/')) return
  const { loggedIn } = useUserSession()
  const isPublic = to.path === '/login' || to.path === '/register'
  if (!loggedIn.value) return isPublic ? undefined : navigateTo({ path: '/login', query: to.path === '/' ? {} : { redirect: to.fullPath } })

  const { load } = useMe()
  const me = await load().catch(() => null)
  if (!me) return isPublic ? undefined : navigateTo('/login')
  if (isPublic || to.path === '/') return me.activeTeam ? navigateTo(`/t/${me.activeTeam}`) : undefined

  if (to.params.team && !me.teams.some(team => team.slug === to.params.team)) {
    return abortNavigation(createError({ statusCode: 404 }))
  }
})

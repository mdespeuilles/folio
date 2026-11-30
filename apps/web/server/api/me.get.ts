export default defineEventHandler(async (event) => {
  const userId = await requireUserId(event)
  const { accounts } = useDatabase()
  const user = await accounts.getUser(userId)
  if (!user) {
    await clearUserSession(event)
    throw apiError(401, 'unauthorized')
  }
  const teams = await accounts.memberships(userId)
  const { activeTeam } = await getUserSession(event)
  return { user, teams, activeTeam: teams.find(team => team.slug === activeTeam)?.slug ?? teams[0]?.slug ?? null }
})

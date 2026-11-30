export default defineTeamHandler(async (event, { team }) => {
  await setUserSession(event, { activeTeam: team.slug })
  return team
})

export default defineTeamHandler(async (_event, { team, withTeam }) => {
  if (!canManageTeam(team.role)) throw apiError(403, 'forbidden_role')
  return withTeam(({ tokens }) => tokens.list())
})

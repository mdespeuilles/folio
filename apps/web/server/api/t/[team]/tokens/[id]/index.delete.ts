export default defineTeamHandler(async (event, { team, withTeam }) => {
  if (!canManageTeam(team.role)) throw apiError(403, 'forbidden_role')
  await withTeam(({ tokens }) => tokens.revoke(uuidParam(event)))
  return { ok: true }
})

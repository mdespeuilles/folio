export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  await withTeam(({ connections }) => connections.revoke(uuidParam(event), userId, canManageTeam(team.role)))
  return { ok: true }
})

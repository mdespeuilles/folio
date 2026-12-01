export default defineTeamHandler(async (event, { team, withTeam }) => {
  const id = uuidParam(event)
  await withTeam(({ shares }) => shares.get(id))
  if (!canManageShares(team.role)) throw apiError(403, 'forbidden_role')
  await withTeam(({ shares }) => shares.revoke(id))
  return { ok: true }
})

export default defineTeamHandler(async (event, { team, withTeam }) => {
  const id = uuidParam(event)
  return withTeam(async ({ shares }) => ({ share: await shares.get(id), inheritedFrom: await shares.inheritedFrom(id), canManage: canManageShares(team.role) }))
})

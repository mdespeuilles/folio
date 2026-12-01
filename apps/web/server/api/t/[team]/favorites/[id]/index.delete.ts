export default defineTeamHandler(async (event, { userId, withTeam }) => {
  await withTeam(({ favorites }) => favorites.remove(userId, uuidParam(event)))
  return { ok: true }
})

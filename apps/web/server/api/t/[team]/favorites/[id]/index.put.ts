export default defineTeamHandler(async (event, { userId, withTeam }) => {
  await withTeam(({ favorites }) => favorites.add(userId, uuidParam(event)))
  return { ok: true }
})

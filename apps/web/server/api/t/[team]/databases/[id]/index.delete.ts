export default defineTeamHandler(async (event, { withTeam }) => {
  await withTeam(({ databases }) => databases.remove(uuidParam(event)))
  return { ok: true }
})

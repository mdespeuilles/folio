export default defineTeamHandler(async (event, { withTeam }) => {
  await withTeam(({ pages }) => pages.restore(uuidParam(event)))
  return { ok: true }
})

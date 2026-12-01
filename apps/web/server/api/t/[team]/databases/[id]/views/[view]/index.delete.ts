export default defineTeamHandler(async (event, { withTeam }) => {
  await withTeam(({ databases }) => databases.removeView(uuidParam(event), uuidParam(event, 'view')))
  return { ok: true }
})

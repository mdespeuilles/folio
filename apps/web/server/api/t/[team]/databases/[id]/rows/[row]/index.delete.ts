export default defineTeamHandler(async (event, { withTeam }) => {
  await withTeam(({ databases }) => databases.removeRow(uuidParam(event), uuidParam(event, 'row')))
  return { ok: true }
})

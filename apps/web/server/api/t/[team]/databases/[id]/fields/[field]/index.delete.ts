export default defineTeamHandler(async (event, { withTeam }) => {
  await withTeam(({ databases }) => databases.removeField(uuidParam(event), uuidParam(event, 'field')))
  return { ok: true }
})

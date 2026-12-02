export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  return withTeam(async ({ pages, versions }) => {
    await pages.getLive(id)
    return versions.list(id)
  })
})

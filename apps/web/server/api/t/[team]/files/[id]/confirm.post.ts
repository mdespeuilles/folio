export default defineTeamHandler(async (event, { team, withTeam }) => {
  const id = uuidParam(event)
  const file = await withTeam(({ files }) => files.get(id))
  const stat = await useObjectStorage().stat(team.id, file.s3Key)
  if (!stat || stat.size !== file.size) throw apiError(409, 'upload_incomplete')
  await withTeam(({ files }) => files.confirm(id))
  return { id }
})

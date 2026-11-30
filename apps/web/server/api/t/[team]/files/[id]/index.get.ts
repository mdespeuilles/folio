export default defineTeamHandler(async (event, { team, withTeam }) => {
  const file = await withTeam(({ files }) => files.getUploaded(uuidParam(event)))
  const url = await useObjectStorage().signDownload(team.id, file.s3Key, { mime: file.mime, filename: file.filename, inline: true })
  setHeader(event, 'Cache-Control', 'private, max-age=240')
  return sendRedirect(event, url, 302)
})

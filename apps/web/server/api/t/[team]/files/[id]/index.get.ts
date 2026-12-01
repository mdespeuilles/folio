export default defineTeamHandler(async (event, { team, withTeam }) => {
  const file = await withTeam(({ files }) => files.getUploaded(uuidParam(event)))
  const url = await useObjectStorage().signDownload(team.id, file.s3Key, {
    mime: file.mime,
    filename: file.filename,
    // Anything else (HTML, SVG, PDF…) is only ever downloaded: it could run scripts.
    inline: getQuery(event).download === undefined && (isImageType(file.mime) || isVideoType(file.mime)),
    // A player asks the same signed address again at every seek.
    expiresIn: isVideoType(file.mime) ? 6 * 3600 : undefined,
  })
  setHeader(event, 'Cache-Control', 'private, max-age=240')
  return sendRedirect(event, url, 302)
})

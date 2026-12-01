export default defineEventHandler(event => translateErrors(async () => {
  const { share, branch } = await requireShare(event)
  if (!hasAccess(event, share)) throw notFound()
  const { page, download } = getQuery(event)
  const file = await publicFile(share, branch, String(page ?? ''), uuidParam(event))
  const url = await useObjectStorage().signDownload(share.teamId, file.s3Key, {
    mime: file.mime,
    filename: file.filename,
    inline: download === undefined && (isImageType(file.mime) || isVideoType(file.mime)),
    expiresIn: isVideoType(file.mime) ? 3600 : 300,
  })
  return sendRedirect(event, url, 302)
}))

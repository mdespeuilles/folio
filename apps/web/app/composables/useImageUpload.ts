const IMAGE_TYPE_SET = new Set<string>(IMAGE_TYPES)
export const isSupportedImage = (type: string) => IMAGE_TYPE_SET.has(type)

const failure = (code: string) => Object.assign(new Error(code), { data: { data: { code } } })

/** Direct browser upload to S3 through a signed URL; resolves to the id of the `files` row. */
export async function uploadImageFile(team: string, pageId: string, file: File): Promise<string> {
  if (!isSupportedImage(file.type)) throw failure('unsupported_image')
  if (file.size > MAX_FILE_SIZE) throw failure('file_too_large')
  const base = `/api/t/${team}/files`
  const { id, uploadUrl } = await $fetch<{ id: string, uploadUrl: string }>(base, {
    method: 'POST', body: { pageId, filename: file.name || 'image', mime: file.type, size: file.size },
  })
  const response = await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } })
  if (!response.ok) throw failure('upload_failed')
  await $fetch(`${base}/${id}/confirm`, { method: 'POST' })
  return id
}

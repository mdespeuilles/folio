const failure = (code: string) => Object.assign(new Error(code), { data: { data: { code } } })

function put(url: string, file: File, mime: string, onProgress?: (ratio: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    // fetch() cannot report the progress of an upload.
    const request = new XMLHttpRequest()
    request.open('PUT', url)
    request.setRequestHeader('Content-Type', mime)
    request.upload.onprogress = event => event.lengthComputable && onProgress?.(event.loaded / event.total)
    request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(failure('upload_failed')))
    request.onerror = () => reject(failure('upload_failed'))
    request.send(file)
  })
}

/** Direct browser upload to S3 through a signed URL; resolves to the id of the `files` row. */
export async function uploadPageFile(team: string, pageId: string, file: File, options: { imageOnly?: boolean, onProgress?: (ratio: number) => void } = {}): Promise<string> {
  const mime = /^[a-z]+\/[\w.+-]+$/.test(file.type) && file.type.length <= 100 ? file.type : 'application/octet-stream'
  if (options.imageOnly && !isImageType(mime)) throw failure('unsupported_image')
  if (!file.size) throw failure('file_empty')
  if (isImageType(mime) && file.size > MAX_FILE_SIZE) throw failure('file_too_large')
  if (file.size > MAX_ATTACHMENT_SIZE) throw failure('attachment_too_large')
  const base = `/api/t/${team}/files`
  const { id, uploadUrl } = await $fetch<{ id: string, uploadUrl: string }>(base, {
    method: 'POST', body: { pageId, filename: (file.name || 'file').slice(-255), mime, size: file.size },
  })
  await put(uploadUrl, file, mime, options.onProgress)
  await $fetch(`${base}/${id}/confirm`, { method: 'POST' })
  return id
}

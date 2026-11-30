import { randomUUID } from 'node:crypto'
import { fileKey } from '@folio/storage'
import { z } from 'zod'

const schema = z.object({
  pageId: z.uuid(),
  filename: z.string().trim().min(1).max(255),
  mime: z.enum(IMAGE_TYPES),
  size: z.int().min(1).max(MAX_FILE_SIZE),
})

export default defineTeamHandler(async (event, { team, withTeam }) => {
  const input = await body(event, schema)
  const id = randomUUID()
  const s3Key = fileKey(team.id, id)
  await withTeam(async ({ pages, files }) => {
    await pages.getLive(input.pageId)
    await files.create({ id, s3Key, ...input })
  })
  return { id, uploadUrl: await useObjectStorage().signUpload(team.id, s3Key, input) }
})

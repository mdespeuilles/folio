import { z } from 'zod'

const schema = z.object({ fileId: z.uuid().nullable() })

export default defineTeamHandler(async (event, { team, withTeam }) => {
  const id = uuidParam(event)
  const { fileId } = await body(event, schema)
  const { page, orphan } = await withTeam(({ pages }) => pages.setCover(id, fileId))
  // After commit: a failed S3 call leaves an unreachable object, never a broken page.
  if (orphan) await useObjectStorage().remove(team.id, [orphan]).catch(error => console.error('[web] S3 cleanup failed', error.message))
  return page
})

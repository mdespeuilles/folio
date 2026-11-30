import { z } from 'zod'

const schema = z.object({ parentId: z.uuid().nullable(), index: z.int().min(0) })

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const { parentId, index } = await body(event, schema)
  await withTeam(({ pages }) => pages.move(id, parentId, index))
  return { ok: true }
})

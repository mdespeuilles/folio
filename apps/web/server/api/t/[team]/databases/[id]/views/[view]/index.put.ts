import { z } from 'zod'

const schema = z.object({ view: z.looseObject({}), index: z.int().min(0).optional() })

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const viewId = uuidParam(event, 'view')
  const input = await body(event, schema)
  await withTeam(({ databases }) => databases.putView(id, { ...input.view, id: viewId }, input.index))
  return { ok: true }
})

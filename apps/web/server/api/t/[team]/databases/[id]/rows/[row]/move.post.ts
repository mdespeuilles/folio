import { z } from 'zod'

const schema = z.object({ afterId: z.uuid().nullable() })

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const rowId = uuidParam(event, 'row')
  const { afterId } = await body(event, schema)
  await withTeam(({ databases }) => databases.moveRow(id, rowId, afterId))
  return { ok: true }
})

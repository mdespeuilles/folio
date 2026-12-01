import { z } from 'zod'

const schema = z.object({ id: z.uuid(), values: z.record(z.uuid(), z.unknown()), afterId: z.uuid().nullable().optional() })

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const input = await body(event, schema)
  return withTeam(({ databases }) => databases.insertRow(id, input))
})

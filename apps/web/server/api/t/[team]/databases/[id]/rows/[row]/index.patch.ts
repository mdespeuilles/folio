import { z } from 'zod'

const schema = z.object({ values: z.record(z.uuid(), z.unknown()) })

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const rowId = uuidParam(event, 'row')
  const { values } = await body(event, schema)
  return withTeam(({ databases }) => databases.updateRow(id, rowId, values))
})

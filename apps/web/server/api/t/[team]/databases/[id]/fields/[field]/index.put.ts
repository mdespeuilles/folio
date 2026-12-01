import { z } from 'zod'

const schema = z.object({ field: z.looseObject({}), index: z.int().min(0).optional(), removedOptions: z.array(z.uuid()).max(200).optional() })

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const fieldId = uuidParam(event, 'field')
  const input = await body(event, schema)
  await withTeam(({ databases }) => databases.putField(id, { ...input.field, id: fieldId }, input.index, input.removedOptions))
  return { ok: true }
})

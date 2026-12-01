import { z } from 'zod'

const schema = z.object({
  title: z.string().max(300).transform(title => title.replaceAll('\u0000', '')).optional(),
  icon: z.enum(PAGE_ICON_NAMES).optional(),
  color: z.enum(PAGE_COLOR_NAMES).optional(),
})

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const patch = await body(event, schema)
  await withTeam(({ databases }) => databases.update(id, patch))
  return { ok: true }
})

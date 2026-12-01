import { z } from 'zod'

const schema = z.object({
  title: z.string().max(300).transform(title => title.replaceAll('\u0000', '')).optional(),
  icon: z.enum(PAGE_ICON_NAMES).optional(),
  color: z.enum(PAGE_COLOR_NAMES).optional(),
  fullWidth: z.boolean().optional(),
  coverPosition: z.int().min(0).max(100).optional(),
})

export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const patch = await body(event, schema)
  return withTeam(({ pages }) => pages.update(id, patch))
})

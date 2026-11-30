import { contentFromJson } from '@folio/editor'
import { z } from 'zod'

const schema = z.object({
  parentId: z.uuid().nullish(),
  title: z.string().max(300).optional(),
  icon: z.enum(PAGE_ICON_NAMES).optional(),
  color: z.enum(PAGE_COLOR_NAMES).optional(),
})

export default defineTeamHandler(async (event, { userId, withTeam }) => {
  const input = await body(event, schema)
  // The first paragraph is created here once, so two tabs never each insert their own.
  return withTeam(({ pages }) => pages.create({ ...input, ...contentFromJson(), createdBy: userId }))
})

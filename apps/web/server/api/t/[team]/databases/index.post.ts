import { z } from 'zod'

const schema = z.object({
  id: z.uuid(),
  pageId: z.uuid(),
  title: z.string().max(300).transform(title => title.replaceAll('\u0000', '')),
  icon: z.enum(PAGE_ICON_NAMES).optional(),
  color: z.enum(PAGE_COLOR_NAMES).optional(),
  fields: z.array(z.unknown()).min(1).max(50),
  views: z.array(z.unknown()).min(1).max(20),
})

export default defineTeamHandler(async (event, { withTeam }) => {
  const input = await body(event, schema)
  return withTeam(async ({ databases }) => {
    await databases.create(input)
    return databases.get(input.id)
  })
})

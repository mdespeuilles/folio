import { z } from 'zod'

const schema = z.object({ name: z.string().trim().min(1).max(80), color: z.enum(PAGE_COLOR_NAMES).optional() })

export default defineEventHandler(async (event) => {
  const userId = await requireUserId(event)
  return useDatabase().accounts.createTeam({ userId, ...await body(event, schema) })
})

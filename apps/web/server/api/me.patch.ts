import { z } from 'zod'

const schema = z.object({ locale: z.enum(['fr', 'en']).optional(), name: z.string().trim().min(1).max(80).optional() })
  .refine(patch => Object.values(patch).some(value => value !== undefined))

export default defineEventHandler(async (event) => {
  const userId = await requireUserId(event)
  const user = await useDatabase().accounts.updateUser(userId, await body(event, schema))
  if (!user) throw apiError(401, 'unauthorized')
  return user
})

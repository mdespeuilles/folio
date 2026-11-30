import { z } from 'zod'

const schema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
  locale: z.enum(['fr', 'en']),
  teamName: z.string().trim().min(1).max(80),
})

export default defineEventHandler(event => translateErrors(async () => {
  if (!useRuntimeConfig(event).registrationEnabled) throw apiError(403, 'registration_closed')
  rateLimit(event, 'register', 20, 60 * 60 * 1000)
  const { user, team } = await useDatabase().accounts.register(await body(event, schema))
  await replaceUserSession(event, { user: { id: user.id }, activeTeam: team.slug })
  return { user, team }
}))

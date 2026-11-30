import { z } from 'zod'

const schema = z.object({ email: z.string().max(254), password: z.string().max(200) })

export default defineEventHandler(async (event) => {
  rateLimit(event, 'login', 20, 15 * 60 * 1000)
  const { email, password } = await body(event, schema)
  const { accounts } = useDatabase()
  const user = await accounts.verifyPassword(email, password)
  if (!user) throw apiError(401, 'invalid_credentials')
  const [team] = await accounts.memberships(user.id)
  await replaceUserSession(event, { user: { id: user.id }, activeTeam: team?.slug })
  return { user, team }
})

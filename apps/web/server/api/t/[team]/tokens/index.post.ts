import { z } from 'zod'

const schema = z.object({ name: z.string().trim().min(1).max(100), write: z.boolean() })

export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  if (!canManageTeam(team.role)) throw apiError(403, 'forbidden_role')
  const { name, write } = await body(event, schema)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { token: await withTeam(({ tokens }) => tokens.create(userId, name, write ? ['read', 'write'] : ['read'])) }
})

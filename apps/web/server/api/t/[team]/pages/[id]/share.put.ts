import { hashPassword } from '@folio/db'
import { z } from 'zod'

const schema = z.object({
  enabled: z.boolean().optional(),
  includeChildren: z.boolean().optional(),
  noindex: z.boolean().optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
  /** null removes the password. */
  password: z.string().min(MIN_SHARE_PASSWORD_LENGTH).max(200).nullable().optional(),
})

export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  const id = uuidParam(event)
  const { password, expiresAt, ...input } = await body(event, schema)
  // Checked first: a member learns nothing about pages they cannot name.
  await withTeam(({ shares }) => shares.get(id))
  if (!canManageShares(team.role)) throw apiError(403, 'forbidden_role')
  const passwordHash = password ? await hashPassword(password) : password
  return withTeam(({ shares }) => shares.save(id, userId, { ...input, passwordHash, expiresAt: typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt }))
})

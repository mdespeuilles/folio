import { verifyPasswordHash } from '@folio/db'
import { z } from 'zod'

const schema = z.object({ password: z.string().max(200) })
const WINDOW_MS = 15 * 60 * 1000

export default defineEventHandler(event => translateErrors(async () => {
  const { share } = await requireShare(event)
  const { password } = await body(event, schema)
  if (!share.passwordHash) return { ok: true }
  // Per visitor, then for everyone: many addresses cannot try many passwords.
  rateLimit(event, `share:${share.id}`, 10, WINDOW_MS)
  rateLimitAll(`share-all:${share.id}`, 300, WINDOW_MS)
  if (!await verifyPasswordHash(share.passwordHash, password)) throw apiError(401, 'wrong_password')
  grantAccess(event, share)
  return { ok: true }
}))

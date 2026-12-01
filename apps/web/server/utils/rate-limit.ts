import type { H3Event } from 'h3'

const attempts = new Map<string, { count: number, resetAt: number }>()

/** Behind the reverse proxy, only the last forwarded address is its own: the others can be forged by the client. */
function clientIp(event: H3Event): string {
  const forwarded = process.env.TRUST_PROXY === 'true' ? getRequestHeader(event, 'x-forwarded-for')?.split(',').pop()?.trim() : undefined
  return forwarded || getRequestIP(event) || 'unknown'
}

/** In-memory limiter: enough for a single web process. */
export function rateLimit(event: H3Event, scope: string, limit: number, windowMs: number) {
  // Test stacks only.
  if (process.env.DISABLE_RATE_LIMIT === 'true') return
  consume(`${scope}:${clientIp(event)}`, limit, windowMs)
}

/** The same for everyone at once, such as the password of one share. */
export function rateLimitAll(scope: string, limit: number, windowMs: number) {
  if (process.env.DISABLE_RATE_LIMIT === 'true') return
  consume(scope, limit, windowMs)
}

function consume(key: string, limit: number, windowMs: number) {
  const now = Date.now()
  if (attempts.size > 5000) for (const [key, entry] of attempts) if (entry.resetAt < now) attempts.delete(key)
  const entry = attempts.get(key)
  if (!entry || entry.resetAt < now) attempts.set(key, { count: 1, resetAt: now + windowMs })
  else if (++entry.count > limit) throw apiError(429, 'too_many_attempts')
}

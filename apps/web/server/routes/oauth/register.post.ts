import { z } from 'zod'

const schema = z.object({ client_name: z.string().max(500).optional(), redirect_uris: z.array(z.string().max(500)).min(1).max(5) })

/** RFC 7591: a program introduces itself. It can do nothing until a person agrees. */
export default defineEventHandler(async (event) => {
  rateLimit(event, 'oauth-register', 60, 60 * 60 * 1000)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const parsed = schema.safeParse(await readBody(event).catch(() => undefined))
  if (!parsed.success) return oauthError(event, 'invalid_client_metadata')
  const { redirect_uris: redirectUris } = parsed.data
  if (!redirectUris.every(isAllowedRedirect)) return oauthError(event, 'invalid_redirect_uri', 'This site is not allowed to connect (MCP_OAUTH_HOSTS)')
  const name = cleanName(parsed.data.client_name ?? '') || new URL(redirectUris[0]!).hostname
  setResponseStatus(event, 201)
  return {
    client_id: clientIdOf(name, redirectUris), client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: redirectUris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }
})

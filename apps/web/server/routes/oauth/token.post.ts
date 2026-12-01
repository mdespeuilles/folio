/** A code, or a refresh token, against an access token. Every refusal is the same: nothing is revealed. */
export default defineEventHandler(async (event) => {
  rateLimit(event, 'oauth-token', 300, 60 * 1000)
  setResponseHeaders(event, { 'Cache-Control': 'no-store', 'Pragma': 'no-cache' })
  const form = await formBody(event)
  if (form.grant_type !== 'authorization_code' && form.grant_type !== 'refresh_token') return oauthError(event, 'unsupported_grant_type')
  if (!readClient(form.client_id)) return oauthError(event, 'invalid_client')
  if (form.resource !== undefined && !isOwnResource(appOrigin(event), form.resource)) return oauthError(event, 'invalid_target')
  const clientId = form.client_id!
  const tokens = form.grant_type === 'refresh_token'
    ? await useDatabase().oauthExchange('refresh', form.refresh_token ?? '', { clientId })
    : await useDatabase().oauthExchange('code', form.code ?? '', { clientId, redirectUri: form.redirect_uri ?? '', codeVerifier: /^[\w.~-]{43,128}$/.test(form.code_verifier ?? '') ? form.code_verifier : undefined })
  if (!tokens) return oauthError(event, 'invalid_grant')
  return { access_token: tokens.accessToken, token_type: 'Bearer', expires_in: tokens.expiresIn, refresh_token: tokens.refreshToken, scope: tokens.scopes.join(' ') }
})

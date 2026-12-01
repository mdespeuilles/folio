/** RFC 7009: the program disconnects. The answer is the same for a token that does not exist. */
export default defineEventHandler(async (event) => {
  rateLimit(event, 'oauth-token', 300, 60 * 1000)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const { token = '', client_id: clientId } = await formBody(event)
  if (!readClient(clientId)) return oauthError(event, 'invalid_client')
  await useDatabase().oauthDisconnect(token, clientId!)
  return {}
})

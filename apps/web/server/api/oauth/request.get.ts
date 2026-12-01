/** What the consent screen shows. */
export default defineEventHandler(async (event) => {
  await requireUserId(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const request = readAuthorization(event, getQuery(event))
  if ('redirect' in request) return request
  return { name: request.client.name, host: new URL(request.redirectUri).hostname, local: isLoopbackUri(request.redirectUri), mayWrite: request.mayWrite }
})

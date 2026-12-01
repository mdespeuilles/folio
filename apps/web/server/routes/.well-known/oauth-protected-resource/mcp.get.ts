/** RFC 9728: where a program learns how to get a token for /mcp. */
export default defineEventHandler((event) => {
  const origin = appOrigin(event)
  return { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: OAUTH_SCOPES, bearer_methods_supported: ['header'], resource_name: 'Folio' }
})

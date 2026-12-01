import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createMcpServer } from '../mcp/server.ts'

const MAX_BODY = 4 * 1024 * 1024
const MINUTE_MS = 60_000

/** MCP, streamable HTTP, without sessions. The token (created by hand, or given by OAuth) gives the team: nothing else can be reached. */
export default defineEventHandler(async (event) => {
  setResponseHeaders(event, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' })
  const database = useDatabase()
  const bearer = /^Bearer (\S+)$/i.exec(getRequestHeader(event, 'authorization') ?? '')?.[1]
  const apiToken = bearer ? await database.apiToken(bearer) : null
  const token = apiToken ?? (bearer ? await database.oauthAccess(bearer) : null)
  const team = token && await database.accounts.membership(token.userId, { id: token.teamId })
  if (!token || !team || team.role === 'guest') {
    rateLimit(event, 'mcp-refused', 60, MINUTE_MS)
    setResponseHeader(event, 'WWW-Authenticate', `Bearer realm="folio"${bearer ? ', error="invalid_token"' : ''}, resource_metadata="${appOrigin(event)}${RESOURCE_METADATA_PATH}"`)
    throw apiError(401, 'unauthorized')
  }
  rateLimitAll(`mcp:${token.id}`, 600, MINUTE_MS)
  if (event.method !== 'POST') {
    setResponseHeader(event, 'Allow', 'POST')
    throw apiError(405, 'method_not_allowed')
  }
  const raw = await readRawBody(event, false)
  if (!raw || raw.length > MAX_BODY) throw apiError(raw ? 413 : 400, 'invalid_input')
  await database.withTeam(team.id, ({ tokens, connections }) => (apiToken ? tokens : connections).touch(token.id))

  const origin = appOrigin(event)
  const server = createMcpServer({ userId: token.userId, team, canWrite: token.scopes.includes('write'), origin, withTeam: fn => database.withTeam(team.id, fn) })
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    const headers = new Headers()
    for (const [name, value] of Object.entries(getRequestHeaders(event))) if (value && name !== 'authorization' && name !== 'cookie') headers.set(name, value)
    return await transport.handleRequest(new Request(`${origin}/mcp`, { method: 'POST', headers, body: new Uint8Array(raw) }))
  }
  finally { event.node.res.once('close', () => { server.close() }) }
})

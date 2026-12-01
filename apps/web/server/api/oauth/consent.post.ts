import { z } from 'zod'

const schema = z.object({ request: z.record(z.string(), z.unknown()), allow: z.boolean(), team: z.string().max(200).optional(), write: z.boolean().optional() })

/** The decision of the person. They choose the team: a program never does. */
export default defineEventHandler(async event => translateErrors(async () => {
  const userId = await requireUserId(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const input = await body(event, schema)
  const request = readAuthorization(event, input.request)
  if ('redirect' in request) return request
  if (!input.allow) return { redirect: request.back({ error: 'access_denied' }) }

  const database = useDatabase()
  const team = await database.accounts.membership(userId, { slug: input.team ?? '' })
  if (!team || team.role === 'guest') throw notFound()
  const code = await database.withTeam(team.id, ({ connections }) => connections.authorize(userId, {
    clientId: request.client.id, clientName: request.client.name, redirectUri: request.redirectUri, codeChallenge: request.codeChallenge,
    scopes: input.write && request.mayWrite ? ['read', 'write'] : ['read'],
  }))
  return { redirect: request.back({ code }) }
}))

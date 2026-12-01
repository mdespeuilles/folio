import { createHash, randomBytes } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest'
import { createDatabase } from '../../packages/db/src/index.ts'
import { ApiClient } from '../support/client.ts'

const baseUrl = inject('baseUrl')
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const database = createDatabase(inject('databaseUrl'))
const sqlClient = new pg.Client({ connectionString: inject('databaseUrl') })
let a: ApiClient
let b: ApiClient
let member: ApiClient
let clientId: string
let pageB: string

const form = async (path: string, fields: Record<string, string>) => {
  const response = await fetch(baseUrl + path, { method: 'POST', body: new URLSearchParams(fields) })
  return { status: response.status, data: await response.json() as any, headers: response.headers }
}
const register = (body: unknown) => fetch(`${baseUrl}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const pkce = () => {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}
const params = (challenge: string, extra: Record<string, string | undefined> = {}) => Object.fromEntries(Object.entries({
  client_id: clientId, redirect_uri: CALLBACK, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'a b&c', scope: 'read write offline_access', resource: `${baseUrl}/mcp`, ...extra,
}).filter(([, value]) => value !== undefined)) as Record<string, string>
const consent = (person: ApiClient, request: Record<string, string>, extra: object = {}) => person.request('POST', '/api/oauth/consent', { request, allow: true, team: person.team.slug, write: true, ...extra })
async function authorize(person: ApiClient, extra: object = {}, query: Record<string, string | undefined> = {}) {
  const { verifier, challenge } = pkce()
  const { status, data } = await consent(person, params(challenge, query), extra)
  expect(status).toBe(200)
  return { verifier, code: new URL(data.redirect).searchParams.get('code')! }
}
const exchange = ({ code, verifier }: { code: string, verifier: string }, extra: Record<string, string> = {}) => form('/oauth/token', { grant_type: 'authorization_code', client_id: clientId, redirect_uri: CALLBACK, code, code_verifier: verifier, resource: `${baseUrl}/mcp`, ...extra })
const refresh = (token: string, extra: Record<string, string> = {}) => form('/oauth/token', { grant_type: 'refresh_token', client_id: clientId, refresh_token: token, ...extra })
const connect = async (person: ApiClient, extra: object = {}) => (await exchange(await authorize(person, extra))).data as { access_token: string, refresh_token: string, scope: string }
async function mcp(token: string, method = 'tools/list', args: object = {}) {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', 'authorization': `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: args }),
  })
  return { status: response.status, data: response.ok ? await response.json() as any : undefined, headers: response.headers }
}
const tool = async (token: string, name: string, args: object) => (await mcp(token, 'tools/call', { name, arguments: args })).data.result
async function asTeam(teamId: string, query: string, values: unknown[] = []) {
  await sqlClient.query('begin')
  await sqlClient.query(`select set_config('app.team_id', $1, true)`, [teamId])
  const result = await sqlClient.query(query, values)
  await sqlClient.query('commit')
  return result
}
const role = (value: string) => asTeam(a.team.id, 'update team_members set role = $1 where team_id = $2 and user_id = $3', [value, a.team.id, member.user.id])
const connections = async (person: ApiClient, team = a) => (await person.request('GET', team.api('/connections'))).data as { id: string, name: string, owner: string, mine: boolean }[]

beforeAll(async () => {
  await sqlClient.connect()
  a = await ApiClient.register(baseUrl, 'alma')
  b = await ApiClient.register(baseUrl, 'bill')
  member = await ApiClient.register(baseUrl, 'mia')
  await asTeam(a.team.id, `insert into team_members (team_id, user_id, role) values ($1, $2, 'member')`, [a.team.id, member.user.id])
  pageB = (await b.request('POST', b.api('/pages'), { title: 'Secret de B' })).data.id
  clientId = (await (await register({ client_name: 'Claude', redirect_uris: [CALLBACK, 'http://localhost/callback'] })).json() as any).client_id
})
afterAll(() => Promise.all([sqlClient.end(), database.close()]))

describe('discovery and registration', () => {
  it('a refused call says where to go', async () => {
    const refused = await fetch(`${baseUrl}/mcp`, { method: 'POST' })
    expect(refused.status).toBe(401)
    const url = /resource_metadata="([^"]+)"/.exec(refused.headers.get('www-authenticate')!)![1]!
    const resource = await (await fetch(url)).json() as any
    expect(resource).toMatchObject({ resource: `${baseUrl}/mcp`, authorization_servers: [baseUrl] })
    expect(await (await fetch(`${baseUrl}/.well-known/oauth-protected-resource`)).json()).toEqual(resource)
    expect(await (await fetch(`${baseUrl}/.well-known/oauth-authorization-server`)).json()).toMatchObject({ issuer: baseUrl, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] })
  })
  it('the address does not depend on what the client says', async () => {
    const forged = await (await fetch(`${baseUrl}/.well-known/oauth-authorization-server`, { headers: { 'x-forwarded-host': 'evil.test', 'x-forwarded-proto': 'https' } })).json() as any
    expect(forged.issuer).toBe(baseUrl)
  })
  it('only accepts known sites and the own computer of the person', async () => {
    for (const uri of ['https://evil.test/cb', 'https://claude.ai.evil.test/cb', 'http://claude.ai/cb', 'https://claude.ai:8443/cb', 'https://claude.ai@evil.test/', 'https://user@claude.ai/cb', 'https://claude.ai/cb#x', 'javascript:alert(1)', 'http://localhost.evil.test/cb', 'http://192.168.1.2/cb', 'custom://claude.ai', 'nope', '']) {
      const response = await register({ redirect_uris: [CALLBACK, uri] })
      expect([response.status, (await response.json() as any).error], uri).toEqual([400, 'invalid_redirect_uri'])
    }
    for (const uri of ['http://localhost:1234/callback', 'http://127.0.0.1/callback', 'http://[::1]:9/cb', 'https://claude.com/cb']) expect((await register({ redirect_uris: [uri] })).status, uri).toBe(201)
    for (const body of [{}, { redirect_uris: [] }, { redirect_uris: 'x' }, null, { redirect_uris: Array.from({ length: 6 }, () => CALLBACK) }]) expect((await register(body)).status).toBe(400)
    const named = await (await register({ client_name: 'Cla‮ude\n\u0000  x', redirect_uris: [CALLBACK] })).json() as any
    expect(named.client_name).toBe('Cla ude x')
  })
})

describe('consent', () => {
  it('needs a session', async () => {
    const query = params(pkce().challenge)
    expect((await fetch(`${baseUrl}/api/oauth/request?${new URLSearchParams(query)}`)).status).toBe(401)
    expect((await fetch(`${baseUrl}/api/oauth/consent`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: query, allow: true, team: a.team.slug }) })).status).toBe(401)
    const screen = await fetch(`${baseUrl}/oauth/authorize?${new URLSearchParams(query)}`, { redirect: 'manual' })
    expect([screen.status, screen.headers.get('location')]).toEqual([302, expect.stringContaining('/login?redirect=/oauth/authorize')])
    expect(screen.headers.get('x-frame-options')).toBe('DENY')
  })
  it('sends nothing back to an address that is not the one of the program', async () => {
    const { challenge } = pkce()
    const [payload, signature] = clientId.split('.') as [string, string]
    const forged = Buffer.from(JSON.stringify(['Claude', ['https://evil.test/cb']])).toString('base64url')
    for (const extra of [{ client_id: 'x' }, { client_id: `${forged}.${signature}` }, { client_id: `${payload}.${signature.slice(1)}` }, { client_id: `${payload}.` }, { client_id: undefined }, { redirect_uri: 'https://evil.test/cb' }, { redirect_uri: `${CALLBACK}/x` }, { redirect_uri: `${CALLBACK}?x=1` }, { redirect_uri: 'http://localhost/other' }, { redirect_uri: undefined }]) {
      const query = params(challenge, extra)
      expect((await consent(a, query)).status, JSON.stringify(extra)).toBe(400)
      expect((await a.request('GET', `/api/oauth/request?${new URLSearchParams(query)}`)).status).toBe(400)
    }
  })
  it('refuses a request without PKCE or for something else, back to the program', async () => {
    for (const [extra, error] of [[{ code_challenge: undefined }, 'invalid_request'], [{ code_challenge_method: 'plain' }, 'invalid_request'], [{ code_challenge: 'short' }, 'invalid_request'], [{ response_type: 'token' }, 'unsupported_response_type'], [{ resource: 'https://other.test/mcp' }, 'invalid_target']] as const) {
      const url = new URL((await consent(a, params(pkce().challenge, extra))).data.redirect)
      expect([url.origin + url.pathname, url.searchParams.get('error'), url.searchParams.get('state'), url.searchParams.get('code')]).toEqual([CALLBACK, error, 'a b&c', null])
    }
  })
  it('gives a code, or the refusal of the person', async () => {
    const granted = new URL((await consent(a, params(pkce().challenge))).data.redirect)
    expect([granted.searchParams.get('state'), granted.searchParams.get('iss')]).toEqual(['a b&c', baseUrl])
    expect(granted.searchParams.get('code')).toMatch(/^foc_/)
    const denied = new URL((await consent(a, params(pkce().challenge), { allow: false })).data.redirect)
    expect([denied.searchParams.get('error'), denied.searchParams.get('code')]).toEqual(['access_denied', null])
    expect((await consent(a, params(pkce().challenge, { redirect_uri: 'http://localhost:51234/callback' }))).status).toBe(200)
  })
  it('only for a team of the person', async () => {
    for (const team of [b.team.slug, 'nope', '', undefined]) expect((await consent(a, params(pkce().challenge), { team })).status).toBe(404)
  })
})

describe('tokens', () => {
  it('reach the chosen team, and no other', async () => {
    const tokens = await connect(a)
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'read write' })
    expect((await mcp(tokens.access_token)).data.result.tools).toHaveLength(12)
    const made = await tool(tokens.access_token, 'create_page', { title: 'Par OAuth' })
    expect(made.isError).toBeFalsy()
    expect((await tool(tokens.access_token, 'search_pages', { query: 'Secret de B' })).content[0].text).not.toContain(pageB)
    for (const [name, args] of [['get_page', { page_id: pageB }], ['update_page', { page_id: pageB, title: 'x' }], ['insert_blocks', { page_id: pageB, markdown: 'x' }]] as const) {
      expect((await tool(tokens.access_token, name, args)).content[0].text).toBe('Not found.')
    }
  })
  it('read only when the person, or the program, says so', async () => {
    const reader = await connect(a, { write: false })
    expect(reader.scope).toBe('read')
    expect((await mcp(reader.access_token)).data.result.tools).toHaveLength(4)
    expect((await exchange(await authorize(a, { write: true }, { scope: 'read' }))).data.scope).toBe('read')
  })
  it('a code needs its proof, its address and its program, once', async () => {
    const other = (await (await register({ client_name: 'Autre', redirect_uris: [CALLBACK] })).json() as any).client_id as string
    const given = await authorize(a)
    for (const extra of [{ code_verifier: randomBytes(32).toString('base64url') }, { code_verifier: '' }, { redirect_uri: 'http://localhost/callback' }, { client_id: other }, { code: `${given.code}x` }, { code: '' }] as Record<string, string>[]) {
      expect(await exchange(given, extra), JSON.stringify(extra)).toMatchObject({ status: 400, data: { error: 'invalid_grant' } })
    }
    expect((await exchange(given, { client_id: 'x' })).data.error).toBe('invalid_client')
    expect((await exchange(given, { resource: 'https://other.test/mcp' })).data.error).toBe('invalid_target')
    expect((await exchange(given, { grant_type: 'password' })).data.error).toBe('unsupported_grant_type')
    const first = await exchange(given)
    expect([first.status, first.headers.get('cache-control')]).toEqual([200, 'no-store'])
    // Presented twice, it may have been stolen.
    expect((await exchange(given)).data.error).toBe('invalid_grant')
    expect((await mcp(first.data.access_token)).status).toBe(401)
    expect((await refresh(first.data.refresh_token)).data.error).toBe('invalid_grant')
  })
  it('one exchange wins when two arrive at once', async () => {
    const given = await authorize(a)
    const statuses = (await Promise.all([exchange(given), exchange(given)])).map(result => result.status).sort()
    expect(statuses).toEqual([200, 400])
  })
  it('each kind only serves its purpose', async () => {
    const tokens = await connect(a)
    const { code } = await authorize(a)
    for (const token of [code, tokens.refresh_token, `${tokens.access_token}x`]) expect((await mcp(token)).status).toBe(401)
    for (const token of [tokens.access_token, code]) expect((await refresh(token)).data.error).toBe('invalid_grant')
    const invalid = await mcp(tokens.refresh_token)
    expect(invalid.headers.get('www-authenticate')).toContain('error="invalid_token"')
    expect((await fetch(`${baseUrl}/mcp?access_token=${tokens.access_token}`, { method: 'POST' })).status).toBe(401)
  })
  it('refresh rotates; an old refresh token ends the connection', async () => {
    const first = await connect(a)
    const other = (await (await register({ client_name: 'Autre', redirect_uris: [CALLBACK] })).json() as any).client_id as string
    expect((await refresh(first.refresh_token, { client_id: other })).data.error).toBe('invalid_grant')
    const second = (await refresh(first.refresh_token)).data
    expect(second.refresh_token).not.toBe(first.refresh_token)
    expect((await mcp(second.access_token)).status).toBe(200)
    // The answer was lost: again, at once.
    expect((await refresh(first.refresh_token)).status).toBe(200)
    await asTeam(a.team.id, `update oauth_tokens set used_at = now() - interval '1 minute' where team_id = $1 and used_at is not null and token_hash = $2`, [a.team.id, createHash('sha256').update(first.refresh_token).digest('hex')])
    expect((await refresh(first.refresh_token)).data.error).toBe('invalid_grant')
    expect((await mcp(second.access_token)).status).toBe(401)
    expect((await refresh(second.refresh_token)).data.error).toBe('invalid_grant')
  })
  it('expire', async () => {
    const tokens = await connect(a)
    const hash = (token: string) => createHash('sha256').update(token).digest('hex')
    const expire = (token: string) => asTeam(a.team.id, `update oauth_tokens set expires_at = now() - interval '1 second' where token_hash = $1`, [hash(token)])
    await expire(tokens.access_token)
    expect((await mcp(tokens.access_token)).status).toBe(401)
    const next = (await refresh(tokens.refresh_token)).data
    expect((await mcp(next.access_token)).status).toBe(200)
    await expire(next.refresh_token)
    expect((await refresh(next.refresh_token)).data.error).toBe('invalid_grant')
    const late = await authorize(a)
    await expire(late.code)
    expect((await exchange(late)).data.error).toBe('invalid_grant')
  })
  it('the program can disconnect itself, and only itself', async () => {
    const tokens = await connect(a)
    const other = (await (await register({ client_name: 'Autre', redirect_uris: [CALLBACK] })).json() as any).client_id as string
    expect((await form('/oauth/revoke', { token: tokens.refresh_token, client_id: other })).status).toBe(200)
    expect((await mcp(tokens.access_token)).status).toBe(200)
    expect((await form('/oauth/revoke', { token: 'nope', client_id: clientId })).status).toBe(200)
    expect((await form('/oauth/revoke', { token: tokens.refresh_token, client_id: clientId })).status).toBe(200)
    expect((await mcp(tokens.access_token)).status).toBe(401)
  })
})

describe('members', () => {
  it('connect for themselves, see and end their own connections only', async () => {
    const mine = await connect(member, { team: a.team.slug })
    const admin = await connect(a)
    const own = await connections(member)
    expect(own).toMatchObject([{ name: 'Claude', host: 'claude.ai', owner: 'mia', mine: true, scopes: ['read', 'write'] }])
    const all = await connections(a)
    expect(new Set(all.map(item => item.owner))).toEqual(new Set(['alma', 'mia']))
    expect(JSON.stringify(all)).not.toContain(mine.access_token)
    const foreign = all.find(item => item.owner === 'alma')!
    expect((await member.request('DELETE', a.api(`/connections/${foreign.id}`))).status).toBe(404)
    expect((await mcp(admin.access_token)).status).toBe(200)
    expect((await a.request('DELETE', a.api(`/connections/${own[0]!.id}`))).status).toBe(200)
    expect((await mcp(mine.access_token)).status).toBe(401)
    expect((await refresh(mine.refresh_token)).data.error).toBe('invalid_grant')
    const again = await connect(member, { team: a.team.slug })
    expect((await member.request('DELETE', a.api(`/connections/${(await connections(member))[0]!.id}`))).status).toBe(200)
    expect((await mcp(again.access_token)).status).toBe(401)
  })
  it('another team sees nothing and ends nothing', async () => {
    const tokens = await connect(a)
    const [connection] = await connections(a)
    expect((await b.request('GET', a.api('/connections'))).status).toBe(404)
    expect((await b.request('DELETE', a.api(`/connections/${connection!.id}`))).status).toBe(404)
    expect((await b.request('DELETE', b.api(`/connections/${connection!.id}`))).status).toBe(404)
    expect(await connections(b, b)).toEqual([])
    expect((await mcp(tokens.access_token)).status).toBe(200)
  })
  it('a connection ends with the role and the membership', async () => {
    const tokens = await connect(member, { team: a.team.slug })
    await role('guest')
    expect((await mcp(tokens.access_token)).status).toBe(401)
    expect((await refresh(tokens.refresh_token)).data.error).toBe('invalid_grant')
    expect((await consent(member, params(pkce().challenge), { team: a.team.slug })).status).toBe(404)
    expect((await member.request('GET', a.api('/connections'))).status).toBe(404)
    await role('member')
    expect((await mcp(tokens.access_token)).status).toBe(200)
    await asTeam(a.team.id, 'delete from team_members where team_id = $1 and user_id = $2', [a.team.id, member.user.id])
    expect((await mcp(tokens.access_token)).status).toBe(401)
    expect((await asTeam(a.team.id, 'select 1 from oauth_grants where user_id = $1', [member.user.id])).rowCount).toBe(0)
    await asTeam(a.team.id, `insert into team_members (team_id, user_id, role) values ($1, $2, 'member')`, [a.team.id, member.user.id])
  })
  it('connections that came to nothing are not shown, and are limited', async () => {
    const lonely = await ApiClient.register(baseUrl, 'lou')
    for (let i = 0; i < 20; i++) expect((await consent(lonely, params(pkce().challenge))).status).toBe(200)
    expect(await connections(lonely, lonely)).toEqual([])
    const refused = await consent(lonely, params(pkce().challenge))
    expect([refused.status, refused.data.data.code]).toEqual([409, 'too_many_connections'])
    await asTeam(lonely.team.id, `update oauth_tokens set expires_at = now() - interval '1 second' where team_id = $1`, [lonely.team.id])
    expect((await consent(lonely, params(pkce().challenge))).status).toBe(200)
    expect((await asTeam(lonely.team.id, 'select 1 from oauth_grants')).rowCount).toBe(1)
  })
})

it('the database only shows the token presented, and stores no token', async () => {
  const tokens = await connect(a)
  expect(await database.oauthAccess(tokens.access_token)).toMatchObject({ teamId: a.team.id, userId: a.user.id, scopes: ['read', 'write'] })
  expect(await database.oauthAccess(tokens.refresh_token)).toBeNull()
  const hash = createHash('sha256').update(tokens.access_token).digest('hex')
  const visible = async (tokenHash: string, query: string) => {
    await sqlClient.query('begin')
    try {
      await sqlClient.query(`select set_config('app.team_id', '', true), set_config('app.token_hash', $1, true)`, [tokenHash])
      return (await sqlClient.query(query)).rowCount
    }
    finally { await sqlClient.query('rollback') }
  }
  expect(await visible(hash, 'select 1 from oauth_tokens')).toBe(1)
  expect(await visible('', 'select 1 from oauth_tokens')).toBe(0)
  expect(await visible(hash, 'select 1 from oauth_grants')).toBe(0)
  expect(await visible(hash, 'delete from oauth_tokens')).toBe(0)
  expect(await visible(hash, `update oauth_tokens set expires_at = now()`)).toBe(0)
  const stored = JSON.stringify((await asTeam(a.team.id, 'select * from oauth_tokens')).rows)
  for (const token of [tokens.access_token, tokens.refresh_token]) expect(stored).not.toContain(token)
})

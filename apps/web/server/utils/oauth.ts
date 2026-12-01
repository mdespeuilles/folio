import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { z } from 'zod'

export const RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource/mcp'
export const OAUTH_SCOPES = ['read', 'write', 'offline_access']
const MAX_BODY = 16 * 1024

export interface OauthClient { id: string, name: string, redirectUris: string[] }

const isLoopback = (url: URL) => url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
export const isLoopbackUri = (uri: string) => isLoopback(new URL(uri))
const allowedHosts = () => (process.env.MCP_OAUTH_HOSTS || 'claude.ai,claude.com').split(',').map(host => host.trim().toLowerCase()).filter(Boolean)

/** Anyone can register a program under any name: only known sites, and the person's own computer, may receive a code. */
export function isAllowedRedirect(uri: string): boolean {
  const url = URL.canParse(uri) ? new URL(uri) : null
  if (!url || uri.length > 500 || url.username || url.password || url.hash) return false
  return isLoopback(url) || (url.protocol === 'https:' && !url.port && allowedHosts().includes(url.hostname))
}

/** Exact match; a program on the person's computer picks its port at the last moment (RFC 8252). */
function matchesRedirect(registered: string, given: string): boolean {
  if (registered === given) return true
  const [a, b] = [new URL(registered), new URL(given)]
  if (!isLoopback(a) || !isLoopback(b)) return false
  a.port = b.port = ''
  return a.href === b.href
}

const sign = (payload: string) => createHmac('sha256', `oauth-client:${requiredEnv('NUXT_APP_SECRET')}`).update(payload).digest('base64url')

/** The id carries what the program declared, signed: registrations, open to anyone, store nothing. */
export function clientIdOf(name: string, redirectUris: string[]): string {
  const payload = Buffer.from(JSON.stringify([name, redirectUris])).toString('base64url')
  return `${payload}.${sign(payload)}`
}
export function readClient(id: unknown): OauthClient | null {
  if (typeof id !== 'string' || id.length > 6000) return null
  const [payload = '', signature = '', ...rest] = id.split('.')
  const [given, expected] = [Buffer.from(signature), Buffer.from(sign(payload))]
  if (rest.length || given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  const [name, redirectUris] = JSON.parse(Buffer.from(payload, 'base64url').toString()) as [string, string[]]
  return { id, name, redirectUris }
}

/** Shown to a person: no control or direction characters. */
export const cleanName = (name: string) => name.replace(/[\p{C}\p{Z}]+/gu, ' ').trim().slice(0, 60)

const authorizationSchema = z.object({
  client_id: z.string().max(6000),
  redirect_uri: z.string().max(500),
  response_type: z.string().optional(),
  code_challenge: z.string().optional(),
  code_challenge_method: z.string().optional(),
  state: z.string().max(4096).optional(),
  scope: z.string().max(500).optional(),
  resource: z.string().max(500).optional(),
})

export interface AuthorizationRequest { client: OauthClient, redirectUri: string, codeChallenge: string, mayWrite: boolean, back: (answer: Record<string, string>) => string }

/** What a program asks, checked. Without a program and an address to trust, nothing is sent back anywhere. */
export function readAuthorization(event: H3Event, query: unknown): AuthorizationRequest | { redirect: string } {
  const parsed = authorizationSchema.safeParse(query)
  const client = parsed.success ? readClient(parsed.data.client_id) : null
  if (!parsed.success || !client) throw apiError(400, 'oauth_invalid_client')
  const { redirect_uri: redirectUri, state, scope, resource, ...input } = parsed.data
  // Checked again: the allowed sites may have changed since the registration.
  if (!isAllowedRedirect(redirectUri) || !client.redirectUris.some(uri => matchesRedirect(uri, redirectUri))) throw apiError(400, 'oauth_invalid_client')

  const origin = appOrigin(event)
  const back = (answer: Record<string, string>) => {
    const url = new URL(redirectUri)
    for (const [key, value] of Object.entries({ ...answer, ...(state !== undefined && { state }), iss: origin })) url.searchParams.set(key, value)
    return url.href
  }
  if (input.response_type !== 'code') return { redirect: back({ error: 'unsupported_response_type' }) }
  if (input.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(input.code_challenge ?? '')) return { redirect: back({ error: 'invalid_request', error_description: 'PKCE with S256 is required' }) }
  if (resource !== undefined && !isOwnResource(origin, resource)) return { redirect: back({ error: 'invalid_target' }) }
  const asked = (scope ?? '').split(' ')
  return { client, redirectUri, codeChallenge: input.code_challenge!, mayWrite: asked.includes('write') || !asked.includes('read'), back }
}

/** Tokens are only ever valid here. */
export const isOwnResource = (origin: string, resource: string) => resource.replace(/\/$/, '') === `${origin}/mcp`

export async function formBody(event: H3Event): Promise<Record<string, string>> {
  const raw = await readRawBody(event, 'utf8')
  return raw && raw.length <= MAX_BODY ? Object.fromEntries(new URLSearchParams(raw)) : {}
}

export function oauthError(event: H3Event, error: string, description?: string) {
  setResponseStatus(event, 400)
  return { error, ...(description && { error_description: description }) }
}

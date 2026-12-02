import { createHmac, timingSafeEqual } from 'node:crypto'
import type { TeamRole } from './schema.ts'

/** A program acting for the person: the MCP, a restore, later the AI. Only `web` signs tokens, so a browser never carries one. */
export type CollabAgent = 'mcp' | 'restore' | 'ai'
export interface CollabClaims { userId: string, teamId: string, pageId: string, role: TeamRole, readOnly: boolean, agent?: CollabAgent, exp: number }

const sign = (payload: string, secret: string) => createHmac('sha256', secret).update(payload).digest()

export function signCollabToken(claims: Omit<CollabClaims, 'exp'>, secret: string, ttlSeconds = 60): string {
  const payload = Buffer.from(JSON.stringify({ ...claims, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url')
  return `${payload}.${sign(payload, secret).toString('base64url')}`
}

export function verifyCollabToken(token: string, secret: string): CollabClaims | null {
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra !== undefined) return null
  const expected = sign(payload, secret)
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as CollabClaims
    return claims.exp > Date.now() / 1000 ? claims : null
  }
  catch { return null }
}

export const collabDocumentName = (teamId: string, pageId: string) => `team:${teamId}:page:${pageId}`

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const DOCUMENT_NAME = new RegExp(`^team:(${UUID}):page:(${UUID})$`)

export function parseCollabDocumentName(name: string): { teamId: string, pageId: string } | null {
  const match = DOCUMENT_NAME.exec(name)
  return match ? { teamId: match[1]!, pageId: match[2]! } : null
}

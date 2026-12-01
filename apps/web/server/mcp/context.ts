import type { Membership, TeamScope } from '@folio/db'
import type { JSONContent } from '@tiptap/core'

export interface McpContext {
  userId: string
  team: Membership
  canWrite: boolean
  /** Address of the app, to give links that open. */
  origin: string
  withTeam: <T>(fn: (scope: TeamScope) => Promise<T>) => Promise<T>
}

/** Answered to the program as a tool error, not as a failure of the server. */
export class ToolError extends Error {}

export const pageUrl = (ctx: McpContext, id: string) => `${ctx.origin}/t/${ctx.team.slug}/p/${id}`
export const databaseUrl = (ctx: McpContext, id: string) => `${ctx.origin}/t/${ctx.team.slug}/d/${id}`

/** Links to pages and databases keep the title they have today. */
export function withTitles(node: JSONContent, title: (id: string) => string | undefined, databaseTitle: (id: string) => string | undefined): JSONContent {
  const attrs = node.attrs
  const label = node.type === 'pageLink' ? title(attrs?.pageId) : node.type === 'mention' && attrs?.kind === 'page' ? title(attrs.target) : node.type === 'database' ? databaseTitle(attrs?.databaseId) : undefined
  return {
    ...node,
    ...(label ? { attrs: { ...attrs, label } } : {}),
    ...(node.content ? { content: node.content.map(child => withTitles(child, title, databaseTitle)) } : {}),
  }
}

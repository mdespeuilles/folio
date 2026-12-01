import type { Membership, TeamScope } from '@folio/db'
import type { H3Event } from 'h3'

export interface TeamContext { userId: string, team: Membership }

export async function requireUserId(event: H3Event): Promise<string> {
  const { user } = await getUserSession(event)
  if (!user) throw apiError(401, 'unauthorized')
  return user.id
}

/** The team comes from the URL, never from the session: two tabs can be open on two teams. */
export async function requireTeam(event: H3Event): Promise<TeamContext> {
  const userId = await requireUserId(event)
  const team = await useDatabase().accounts.membership(userId, { slug: getRouterParam(event, 'team') ?? '' })
  // Guests will only reach pages shared with them (step 7): none exist yet.
  if (!team || team.role === 'guest') throw notFound()
  return { userId, team }
}

/** Public links, members and tokens belong to the owner and the admins. */
export const canManageShares = (role: TeamContext['team']['role']) => role === 'owner' || role === 'admin'

/** Every business route goes through here: membership check, team-scoped data access, 404 for anything foreign. */
export const defineTeamHandler = <T>(handler: (event: H3Event, ctx: TeamContext & {
  withTeam: <R>(fn: (scope: TeamScope) => Promise<R>) => Promise<R>
}) => Promise<T>) => defineEventHandler(async event => translateErrors(async () => {
  const ctx = await requireTeam(event)
  return handler(event, { ...ctx, withTeam: fn => useDatabase().withTeam(ctx.team.id, fn) })
}))

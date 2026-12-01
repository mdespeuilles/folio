import { asc, eq } from 'drizzle-orm'
import type { Tx } from '../client.ts'
import { teamMembers, users } from '../schema.ts'

export interface MemberSummary { id: string, name: string }

/** Names only: e-mail addresses are not needed to mention someone. */
export function membersRepo(tx: Tx, teamId: string) {
  return {
    list: (): Promise<MemberSummary[]> =>
      tx.select({ id: users.id, name: users.name }).from(teamMembers)
        .innerJoin(users, eq(users.id, teamMembers.userId))
        .where(eq(teamMembers.teamId, teamId))
        .orderBy(asc(users.name)),
  }
}

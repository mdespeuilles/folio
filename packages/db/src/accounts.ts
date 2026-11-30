import { randomBytes, randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { type Db, scoped } from './client.ts'
import { ConflictError } from './errors.ts'
import { teamMembers, teams, users, type TeamRole } from './schema.ts'

export type User = Pick<typeof users.$inferSelect, 'id' | 'email' | 'name' | 'locale'>
export type Team = Pick<typeof teams.$inferSelect, 'id' | 'name' | 'slug' | 'icon' | 'color'>
export type Membership = Team & { role: TeamRole }

const userFields = { id: users.id, email: users.email, name: users.name, locale: users.locale }
const teamFields = { id: teams.id, name: teams.name, slug: teams.slug, icon: teams.icon, color: teams.color }

const slugify = (name: string) => {
  const base = name.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  // RLS hides other teams' slugs, so uniqueness relies on a random suffix plus the unique index.
  return `${base || 'team'}-${randomBytes(3).toString('hex')}`
}
const isUniqueViolation = (error: unknown): boolean => {
  const e = error as { code?: string, cause?: { code?: string } }
  return e?.code === '23505' || e?.cause?.code === '23505'
}
// Loaded on demand: the collab server shares this package but never hashes passwords.
const argon2 = () => import('argon2').then(m => m.default)
let dummyHash: Promise<string> | undefined

/** Accounts and memberships: the only queries that legitimately span teams, always for one user. */
export function accounts(db: Db) {
  const createTeam = (input: { userId: string, name: string, color?: string, icon?: string }): Promise<Membership> => {
    const id = randomUUID()
    return scoped(db, { teamId: id, userId: input.userId }, async (tx) => {
      const [team] = await tx.insert(teams).values({
        id, name: input.name, slug: slugify(input.name), ...(input.color && { color: input.color }), ...(input.icon && { icon: input.icon }),
      }).returning(teamFields)
      await tx.insert(teamMembers).values({ teamId: id, userId: input.userId, role: 'owner' })
      return { ...team!, role: 'owner' as const }
    })
  }

  return {
    createTeam,

    /** Creates the account and its personal team in one transaction. */
    async register(input: { email: string, name: string, password: string, locale: string, teamName: string }): Promise<{ user: User, team: Membership }> {
      const passwordHash = await (await argon2()).hash(input.password)
      const userId = randomUUID()
      const teamId = randomUUID()
      try {
        return await scoped(db, { teamId, userId }, async (tx) => {
          const [user] = await tx.insert(users).values({
            id: userId, email: input.email.toLowerCase(), name: input.name, locale: input.locale, passwordHash,
          }).returning(userFields)
          const [team] = await tx.insert(teams).values({ id: teamId, name: input.teamName, slug: slugify(input.name), icon: 'home' }).returning(teamFields)
          await tx.insert(teamMembers).values({ teamId, userId, role: 'owner' })
          return { user: user!, team: { ...team!, role: 'owner' as const } }
        })
      }
      catch (error) {
        if (isUniqueViolation(error)) throw new ConflictError('email_taken')
        throw error
      }
    },

    async verifyPassword(email: string, password: string): Promise<User | null> {
      const [row] = await db.select({ ...userFields, passwordHash: users.passwordHash }).from(users).where(eq(users.email, email.toLowerCase()))
      // Always verify a hash, so response time does not reveal whether the account exists.
      const hash = row?.passwordHash ?? await (dummyHash ??= argon2().then(a => a.hash(randomBytes(16))))
      const ok = await (await argon2()).verify(hash, password)
      if (!row || !ok) return null
      const { passwordHash: _, ...user } = row
      return user
    },

    async getUser(id: string): Promise<User | null> {
      const [row] = await db.select(userFields).from(users).where(eq(users.id, id))
      return row ?? null
    },

    async updateUser(id: string, patch: { locale?: string, name?: string }): Promise<User | null> {
      const [row] = await db.update(users).set(patch).where(eq(users.id, id)).returning(userFields)
      return row ?? null
    },

    memberships: (userId: string): Promise<Membership[]> =>
      scoped(db, { userId }, tx => tx.select({ ...teamFields, role: teamMembers.role }).from(teamMembers)
        .innerJoin(teams, eq(teams.id, teamMembers.teamId))
        .where(eq(teamMembers.userId, userId))
        .orderBy(asc(teamMembers.createdAt))),

    /** Null when the team does not exist or the user is not a member: callers answer 404 in both cases. */
    async membership(userId: string, team: { slug: string } | { id: string }): Promise<Membership | null> {
      const [row] = await scoped(db, { userId }, tx => tx.select({ ...teamFields, role: teamMembers.role }).from(teamMembers)
        .innerJoin(teams, eq(teams.id, teamMembers.teamId))
        .where(and(eq(teamMembers.userId, userId), 'slug' in team ? eq(teams.slug, team.slug) : eq(teams.id, team.id))))
      return row ?? null
    },
  }
}

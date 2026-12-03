import { sql } from 'drizzle-orm'
import type { Field, RowValues, View } from './model.ts'
import {
  type AnyPgColumn, type PgTableExtraConfigValue, bigint, boolean, check, customType, doublePrecision, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey,
  text, timestamp, unique, uniqueIndex, uuid, vector,
} from 'drizzle-orm/pg-core'

const bytea = customType<{ data: Uint8Array, driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: value => Buffer.from(value),
  fromDriver: value => new Uint8Array(value),
})
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

export const teamRole = pgEnum('team_role', ['owner', 'admin', 'member', 'guest'])
export type TeamRole = (typeof teamRole.enumValues)[number]

/** Accounts are global: the only table without any team scope. */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  locale: text('locale').notNull().default('fr'),
  createdAt: createdAt(),
})

export const teams = pgTable('teams', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  icon: text('icon').notNull().default('users'),
  color: text('color').notNull().default('sky'),
  createdAt: createdAt(),
})

export const teamMembers = pgTable('team_members', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: teamRole('role').notNull(),
  createdAt: createdAt(),
}, t => [
  primaryKey({ columns: [t.teamId, t.userId] }),
  index('team_members_user_idx').on(t.userId),
])

export const pages = pgTable('pages', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id'),
  position: integer('position').notNull().default(0),
  title: text('title').notNull().default(''),
  icon: text('icon').notNull().default('file-text'),
  color: text('color').notNull().default('sky'),
  fullWidth: boolean('full_width').notNull().default(false),
  /** Banner at the top of the page: a file uploaded on this very page. */
  coverFileId: uuid('cover_file_id'),
  /** Vertical focus of the banner, in percent. */
  coverPosition: integer('cover_position').notNull().default(50),
  ydoc: bytea('ydoc').notNull(),
  contentJson: jsonb('content_json').$type<Record<string, unknown>>().notNull(),
  contentText: text('content_text').notNull().default(''),
  search: tsvector('search').generatedAlwaysAs(
    sql`setweight(to_tsvector('folio_fr'::regconfig, title), 'A') || setweight(to_tsvector('folio_fr'::regconfig, left(content_text, 400000)), 'B')`,
  ),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (t): PgTableExtraConfigValue[] => [
  unique('pages_team_id_id_key').on(t.teamId, t.id),
  // Composite key: a parent page can only belong to the same team.
  foreignKey({
    name: 'pages_parent_fk',
    columns: [t.teamId, t.parentId],
    foreignColumns: [t.teamId, t.id] as [AnyPgColumn, AnyPgColumn],
  }).onDelete('cascade'),
  // In SQL: ON DELETE SET NULL (cover_file_id), which Drizzle cannot express (see migration 0004).
  foreignKey({
    name: 'pages_cover_fk',
    columns: [t.teamId, t.coverFileId],
    foreignColumns: [files.teamId, files.id] as [AnyPgColumn, AnyPgColumn],
  }),
  index('pages_team_parent_idx').on(t.teamId, t.parentId, t.position),
  index('pages_search_idx').using('gin', t.search),
])

export const files = pgTable('files', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull(),
  s3Key: text('s3_key').notNull().unique(),
  filename: text('filename').notNull(),
  mime: text('mime').notNull(),
  size: bigint('size', { mode: 'number' }).notNull(),
  /** Null until the browser upload has been confirmed against S3. */
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }),
  createdAt: createdAt(),
}, t => [
  foreignKey({
    name: 'files_page_fk',
    columns: [t.teamId, t.pageId],
    foreignColumns: [pages.teamId, pages.id],
  }).onDelete('cascade'),
  unique('files_team_id_id_key').on(t.teamId, t.id),
  index('files_team_page_idx').on(t.teamId, t.pageId),
])

/** Personal shortcuts: they disappear with the page, or when the person leaves the team. */
export const favorites = pgTable('favorites', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  pageId: uuid('page_id').notNull(),
  createdAt: createdAt(),
}, t => [
  primaryKey({ columns: [t.teamId, t.userId, t.pageId] }),
  foreignKey({ name: 'favorites_member_fk', columns: [t.teamId, t.userId], foreignColumns: [teamMembers.teamId, teamMembers.userId] }).onDelete('cascade'),
  foreignKey({ name: 'favorites_page_fk', columns: [t.teamId, t.pageId], foreignColumns: [pages.teamId, pages.id] }).onDelete('cascade'),
  index('favorites_page_idx').on(t.teamId, t.pageId),
])

/** A database lives on a page and follows it to the trash. `fields` and `views` are typed lists (see model.ts). */
export const databases = pgTable('databases', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull(),
  title: text('title').notNull().default(''),
  icon: text('icon').notNull().default('table'),
  color: text('color').notNull().default('pink'),
  fields: jsonb('fields').$type<Field[]>().notNull(),
  views: jsonb('views').$type<View[]>().notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  unique('databases_team_id_id_key').on(t.teamId, t.id),
  foreignKey({ name: 'databases_page_fk', columns: [t.teamId, t.pageId], foreignColumns: [pages.teamId, pages.id] }).onDelete('cascade'),
  index('databases_team_page_idx').on(t.teamId, t.pageId),
])

/** A row is not a page. `values` is keyed by field id; an empty value has no key. */
export const databaseRows = pgTable('database_rows', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  databaseId: uuid('database_id').notNull(),
  position: doublePrecision('position').notNull(),
  values: jsonb('values').$type<RowValues>().notNull(),
  /** Values as text, kept by the repository: feeds the search index. */
  searchText: text('search_text').notNull().default(''),
  search: tsvector('search').generatedAlwaysAs(sql`to_tsvector('folio_fr'::regconfig, search_text)`),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, t => [
  foreignKey({ name: 'database_rows_database_fk', columns: [t.teamId, t.databaseId], foreignColumns: [databases.teamId, databases.id] }).onDelete('cascade'),
  index('database_rows_team_database_idx').on(t.teamId, t.databaseId, t.position),
  index('database_rows_search_idx').using('gin', t.search),
])

/** Public link to a page. A revoked link never comes back: publishing again makes another one. */
export const shares = pgTable('shares', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull(),
  slug: text('slug').notNull().unique(),
  enabled: boolean('enabled').notNull().default(true),
  includeChildren: boolean('include_children').notNull().default(false),
  noindex: boolean('noindex').notNull().default(true),
  passwordHash: text('password_hash'),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, t => [
  foreignKey({ name: 'shares_page_fk', columns: [t.teamId, t.pageId], foreignColumns: [pages.teamId, pages.id] }).onDelete('cascade'),
  uniqueIndex('shares_active_page_key').on(t.teamId, t.pageId).where(sql`${t.revokedAt} is null`),
])

/** Access of a program (MCP) to one team, on behalf of a member: it disappears with them. Only the hash is stored. */
export const apiTokens = pgTable('api_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  /** First characters, to recognize it. */
  hint: text('hint').notNull(),
  scopes: text('scopes').array().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: createdAt(),
}, t => [
  foreignKey({ name: 'api_tokens_member_fk', columns: [t.teamId, t.userId], foreignColumns: [teamMembers.teamId, teamMembers.userId] }).onDelete('cascade'),
  index('api_tokens_team_idx').on(t.teamId, t.userId),
])

/** A program connected by OAuth to one team, on behalf of a member: it disappears with them. */
export const oauthGrants = pgTable('oauth_grants', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull(),
  /** SHA-256 of the client id: its tokens only work with it. */
  clientHash: text('client_hash').notNull(),
  clientName: text('client_name').notNull(),
  /** Where the program was sent back to, to recognize it. */
  redirectHost: text('redirect_host').notNull(),
  scopes: text('scopes').array().notNull(),
  /** Null until the program has exchanged its code. */
  connectedAt: timestamp('connected_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: createdAt(),
}, t => [
  unique('oauth_grants_team_id_id_unique').on(t.teamId, t.id),
  foreignKey({ name: 'oauth_grants_member_fk', columns: [t.teamId, t.userId], foreignColumns: [teamMembers.teamId, teamMembers.userId] }).onDelete('cascade'),
  index('oauth_grants_team_idx').on(t.teamId, t.userId),
])

/** Codes, access and refresh tokens of a connection. Only the hashes are stored. */
export const oauthTokens = pgTable('oauth_tokens', {
  tokenHash: text('token_hash').primaryKey(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  grantId: uuid('grant_id').notNull(),
  kind: text('kind', { enum: ['code', 'access', 'refresh'] }).notNull(),
  /** Codes only: what the exchange has to prove. */
  codeChallenge: text('code_challenge'),
  redirectUri: text('redirect_uri'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** Codes and refresh tokens are used once: presented again, they end the connection. */
  usedAt: timestamp('used_at', { withTimezone: true }),
}, t => [
  foreignKey({ name: 'oauth_tokens_grant_fk', columns: [t.teamId, t.grantId], foreignColumns: [oauthGrants.teamId, oauthGrants.id] }).onDelete('cascade'),
  check('oauth_tokens_kind_check', sql`${t.kind} in ('code', 'access', 'refresh')`),
  index('oauth_tokens_grant_idx').on(t.teamId, t.grantId),
])

/** What a page said at a moment. Kept in the database, readable (JSON): the history can be exported like the page. */
export const pageVersions = pgTable('page_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull(),
  title: text('title').notNull(),
  contentJson: jsonb('content_json').$type<Record<string, unknown>>().notNull(),
  /** SHA-256 of the content: the same state is never kept twice in a row. */
  contentHash: text('content_hash').notNull(),
  /** `auto` while people write, `before` just ahead of a program or a restore, `restored` right after a restore. */
  kind: text('kind', { enum: ['auto', 'before', 'restored'] }).notNull(),
  /** Who changed the page since the previous version, as they were named then; `agent` for a program acting for them. */
  authors: jsonb('authors').$type<{ id: string, name: string, agent?: string }[]>().notNull().default([]),
  createdAt: createdAt(),
}, t => [
  foreignKey({ name: 'page_versions_page_fk', columns: [t.teamId, t.pageId], foreignColumns: [pages.teamId, pages.id] }).onDelete('cascade'),
  check('page_versions_kind_check', sql`${t.kind} in ('auto', 'before', 'restored')`),
  index('page_versions_page_idx').on(t.teamId, t.pageId, t.createdAt),
])

/**
 * Passages of the live text of pages, with their embedding, for semantic search.
 * Derived and disposable: recomputed whenever the page, or the model, changes.
 */
export const pageChunks = pgTable('page_chunks', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull(),
  /** Order in the page: 0 holds the title and the beginning. */
  position: integer('position').notNull(),
  /** The passage, quoted as a source. */
  content: text('content').notNull(),
  /** md5 of the title and the text it was cut from (see migration 0011): a page whose hash differs is recomputed. */
  sourceHash: text('source_hash').notNull(),
  model: text('model').notNull(),
  embedding: vector('embedding', { dimensions: 384 }).notNull(),
  createdAt: createdAt(),
}, t => [
  primaryKey({ columns: [t.teamId, t.pageId, t.position] }),
  foreignKey({ name: 'page_chunks_page_fk', columns: [t.teamId, t.pageId], foreignColumns: [pages.teamId, pages.id] }).onDelete('cascade'),
])

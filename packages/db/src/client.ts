import { sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import * as schema from './schema.ts'

export type Schema = typeof schema
export type Db = NodePgDatabase<Schema>
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export function createPool(url: string, max = 10) {
  const pool = new pg.Pool({ connectionString: url, max })
  // An idle connection dropped by Postgres must not crash the process.
  pool.on('error', error => console.error('[db] idle client error', error.message))
  return { pool, db: drizzle(pool, { schema }) }
}

/** Opens a transaction whose RLS scope is limited to the given team and/or user. */
export function scoped<T>(db: Db, scope: { teamId?: string, userId?: string, shareSlug?: string, tokenHash?: string }, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    // set_config(..., true) is SET LOCAL with bind parameters.
    await tx.execute(sql`select set_config('app.team_id', ${scope.teamId ?? ''}, true), set_config('app.user_id', ${scope.userId ?? ''}, true), set_config('app.share_slug', ${scope.shareSlug ?? ''}, true), set_config('app.token_hash', ${scope.tokenHash ?? ''}, true)`)
    return fn(tx)
  })
}

import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

/** Applies migrations as the owner role, after making sure the restricted application role exists. */
export async function runMigrations(ownerUrl: string, appUrl: string, migrationsFolder: string) {
  const app = new URL(appUrl)
  const appRole = decodeURIComponent(app.username)
  const client = new pg.Client({ connectionString: ownerUrl })
  await client.connect()
  try {
    const role = client.escapeIdentifier(appRole)
    const password = client.escapeLiteral(decodeURIComponent(app.password))
    const { rowCount } = await client.query('select 1 from pg_roles where rolname = $1', [appRole])
    await client.query(`${rowCount ? 'alter' : 'create'} role ${role} login nosuperuser nobypassrls nocreatedb nocreaterole password ${password}`)
    await migrate(drizzle(client), { migrationsFolder })
    await client.query(`grant usage on schema public to ${role}`)
    await client.query(`grant select, insert, update, delete on all tables in schema public to ${role}`)
    await client.query(`grant execute on all functions in schema public to ${role}`)
  }
  finally {
    await client.end()
  }
}

if (import.meta.main) {
  const { DATABASE_OWNER_URL, DATABASE_URL, MIGRATIONS_DIR } = process.env
  if (!DATABASE_OWNER_URL || !DATABASE_URL) throw new Error('DATABASE_OWNER_URL and DATABASE_URL are required')
  await runMigrations(DATABASE_OWNER_URL, DATABASE_URL, MIGRATIONS_DIR ?? fileURLToPath(new URL('../migrations', import.meta.url)))
  console.log('[db] migrations applied')
}

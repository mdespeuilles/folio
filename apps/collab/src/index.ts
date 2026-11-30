import { createDatabase } from '@folio/db'
import { createCollabServer } from './server.ts'

const env = (key: string) => {
  const value = process.env[key]
  if (!value) throw new Error(`${key} is required`)
  return value
}

const secret = env('COLLAB_SECRET')
if (secret.length < 32) throw new Error('COLLAB_SECRET must be at least 32 characters long')
const port = Number(process.env.COLLAB_PORT ?? 3101)
const database = createDatabase(env('DATABASE_URL'))
await database.assertRestrictedRole()

await createCollabServer({ port, address: process.env.COLLAB_HOST ?? '0.0.0.0', secret, database }).listen()
console.log(`[collab] listening on ${port}`)

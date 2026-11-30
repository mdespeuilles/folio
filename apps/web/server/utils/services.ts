import { createDatabase, type Database } from '@folio/db'
import { createStorage, storageConfigFromEnv, type Storage } from '@folio/storage'

let database: Database | undefined
let storage: Storage | undefined

export function requiredEnv(key: string): string {
  const value = process.env[key]
  if (!value) throw new Error(`${key} is required`)
  return value
}
export const useDatabase = () => database ??= createDatabase(requiredEnv('DATABASE_URL'))
export const useObjectStorage = () => storage ??= createStorage(storageConfigFromEnv())
export function useCollabSecret() {
  const secret = requiredEnv('COLLAB_SECRET')
  if (secret.length < 32) throw new Error('COLLAB_SECRET must be at least 32 characters long')
  return secret
}

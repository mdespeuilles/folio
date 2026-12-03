import { type ChildProcess, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { runMigrations } from '../../packages/db/src/migrate.ts'
import { createStorage, storageConfigFromEnv } from '../../packages/storage/src/index.ts'
import { FAKE_ANTHROPIC_KEY, startFakeAnthropic } from './fake-anthropic.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))

export interface Stack { baseUrl: string, collabUrl: string, collabSecret: string, databaseUrl: string, stop: () => Promise<void>, restartCollab: () => Promise<void>, stopCollab: () => Promise<void>, startCollab: () => Promise<void> }

async function waitFor(url: string, child: ChildProcess) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`process behind ${url} exited with ${child.exitCode}`)
    if (await fetch(url).then(r => r.ok, () => false)) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error(`${url} did not start`)
}

/** Fresh database, bucket and servers (production builds), isolated from the development data. */
export async function startStack(name: string, port: number): Promise<Stack> {
  process.loadEnvFile(`${root}/.env`)
  const database = `folio_${name}`
  const ownerUrl = new URL(process.env.DATABASE_OWNER_URL!)
  const admin = new pg.Client({ connectionString: ownerUrl.href })
  await admin.connect()
  await admin.query(`drop database if exists ${database} with (force)`)
  await admin.query(`create database ${database}`)
  await admin.end()
  ownerUrl.pathname = `/${database}`
  const appUrl = new URL(process.env.DATABASE_URL!)
  appUrl.pathname = `/${database}`
  await runMigrations(ownerUrl.href, appUrl.href, `${root}/packages/db/migrations`)

  const collabPort = port + 1
  // Never the real model, whatever .env says.
  const anthropic = await startFakeAnthropic(port + 5)
  const env = {
    ...process.env,
    DATABASE_URL: appUrl.href,
    APP_ORIGIN: `http://localhost:${port}`,
    S3_BUCKET: `folio-${name}`,
    NUXT_HOST: '127.0.0.1', NUXT_PORT: String(port), PORT: String(port),
    COLLAB_PORT: String(collabPort), COLLAB_HOST: '127.0.0.1',
    NUXT_PUBLIC_COLLAB_URL: `ws://localhost:${collabPort}`,
    NUXT_SESSION_COOKIE_SECURE: 'false',
    NUXT_REGISTRATION_ENABLED: 'true',
    DISABLE_RATE_LIMIT: 'true',
    ANTHROPIC_API_KEY: FAKE_ANTHROPIC_KEY, ANTHROPIC_BASE_URL: anthropic.url, AI_MODEL: '', AI_EFFORT: '',
    // Word hashes instead of the model: instant, and nothing to download.
    SEMANTIC_SEARCH: 'fake', SEMANTIC_INDEX_INTERVAL_MS: '300',
  }
  await createStorage(storageConfigFromEnv(env)).ensureBucket()

  const run = (file: string) => spawn(process.execPath, [`${root}/${file}`], { env, stdio: ['ignore', 'inherit', 'inherit'] })
  const kill = (child: ChildProcess) => new Promise<void>((resolve) => {
    if (child.exitCode !== null) return resolve()
    child.once('exit', () => resolve())
    child.kill('SIGTERM')
    setTimeout(() => child.kill('SIGKILL'), 8000).unref()
  })
  const web = run('apps/web/.output/server/index.mjs')
  let collab = run('apps/collab/dist/index.mjs')
  const baseUrl = `http://localhost:${port}`
  const collabHealth = `http://localhost:${collabPort}/health`
  await Promise.all([waitFor(`${baseUrl}/api/health`, web), waitFor(collabHealth, collab)])
  const startCollab = async () => { collab = run('apps/collab/dist/index.mjs'); await waitFor(collabHealth, collab) }
  const stopCollab = () => kill(collab)

  return {
    baseUrl, collabUrl: `ws://localhost:${collabPort}`, collabSecret: process.env.COLLAB_SECRET!, databaseUrl: appUrl.href,
    startCollab, stopCollab,
    restartCollab: async () => { await stopCollab(); await startCollab() },
    stop: async () => { await Promise.all([kill(web), kill(collab), anthropic.stop()]) },
  }
}

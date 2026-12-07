import { parseArgs } from 'node:util'
import { createDatabase } from '../packages/db/src/index.ts'
import { isUuid } from '../packages/db/src/model.ts'
import { createStorage, storageConfigFromEnv } from '../packages/storage/src/index.ts'
import { airtable } from './airtable/client.ts'
import { planImport } from './airtable/plan.ts'
import { resolveAttachmentSizes, writeImport } from './airtable/write.ts'

const help = `Usage: pnpm import:airtable --base <id or exact name> [--dry-run | --apply [--parent <Folio page id>]]

The default is a dry run. It reads the Airtable base and prints a JSON report.
AIRTABLE_TOKEN needs data.records:read and schema.bases:read on the base.
--apply additionally needs a write-enabled FOLIO_TOKEN; this token selects the destination team.
Folio writes use DATABASE_URL (restricted app role) and the standard S3 settings.
Rerun the same command after an interruption. The import keeps existing rows as they are.`

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

async function main() {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, help: { type: 'boolean', short: 'h' }, 'dry-run': { type: 'boolean' }, apply: { type: 'boolean' }, parent: { type: 'string' } },
  })
  if (values.help) {
    console.log(help)
    return
  }
  if (!values.base?.trim()) throw new Error('Give --base with the Airtable base ID or exact name. See --help.')
  if (values.apply && values['dry-run']) throw new Error('Choose either --apply or --dry-run')
  if (values.parent !== undefined && (!values.apply || !isUuid(values.parent))) throw new Error('--parent needs --apply and a Folio page UUID')
  const client = airtable(required('AIRTABLE_TOKEN'))
  if (!values.apply) {
    const plan = planImport(await client.read(values.base), 'preview')
    await resolveAttachmentSizes(plan, client)
    console.log(JSON.stringify(plan.report, null, 2))
    if (plan.problems.length) process.exitCode = 2
    return
  }

  const folioToken = required('FOLIO_TOKEN')
  const storage = createStorage(storageConfigFromEnv())
  const database = createDatabase(required('DATABASE_URL'), { max: 5 })
  try {
    await database.assertRestrictedRole()
    const token = await database.apiToken(folioToken)
    const team = token && await database.accounts.membership(token.userId, { id: token.teamId })
    if (!token?.scopes.includes('write') || !team || team.role === 'guest') throw new Error('FOLIO_TOKEN must be valid and have write access to its team')
    if (values.parent) await database.withTeam(team.id, ({ pages }) => pages.getLive(values.parent!))
    const user = await database.accounts.getUser(token.userId)
    console.error(`Destination Folio team: ${team.slug}`)
    const plan = planImport(await client.read(values.base), team.id, user?.locale)
    await resolveAttachmentSizes(plan, client)
    console.log(JSON.stringify(plan.report, null, 2))
    const result = await writeImport(plan, { database, storage, teamId: team.id, userId: token.userId, parentId: values.parent }, client, message => console.error(message))
    console.log(JSON.stringify({ ...result, path: `/t/${team.slug}/p/${result.pageId}` }, null, 2))
  }
  finally { await database.close() }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unexpected import error'
    // Drizzle's diagnostic can include actual row values. Do not copy those into import logs.
    console.error(message.startsWith('Failed query:') ? 'Folio could not complete a database operation' : message)
    process.exitCode = 1
  })
}

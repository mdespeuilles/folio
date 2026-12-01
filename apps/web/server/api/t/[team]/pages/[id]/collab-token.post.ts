import { SCHEMA_VERSION } from '@folio/editor'
import { collabDocumentName, signCollabToken } from '@folio/db/collab-token'

export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  const page = await withTeam(({ pages }) => pages.get(uuidParam(event)))
  // A tab left open across an update would delete the blocks it does not know.
  const { schemaVersion } = await readBody<{ schemaVersion?: unknown }>(event).catch(() => undefined) ?? {}
  if (schemaVersion !== SCHEMA_VERSION) throw apiError(409, 'outdated_client')
  return {
    name: collabDocumentName(team.id, page.id),
    token: signCollabToken({ userId, teamId: team.id, pageId: page.id, role: team.role, readOnly: page.deletedAt !== null }, useCollabSecret()),
  }
})

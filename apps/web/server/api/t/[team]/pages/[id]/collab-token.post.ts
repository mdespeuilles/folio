import { collabDocumentName, signCollabToken } from '@folio/db/collab-token'

export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  const page = await withTeam(({ pages }) => pages.get(uuidParam(event)))
  return {
    name: collabDocumentName(team.id, page.id),
    token: signCollabToken({ userId, teamId: team.id, pageId: page.id, role: team.role, readOnly: page.deletedAt !== null }, useCollabSecret()),
  }
})

import { writeDocument } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'

/** Through the collab server, like a tab: open tabs follow, and the page as it was just before is kept in the history. */
export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  const id = uuidParam(event)
  const versionId = uuidParam(event, 'version')
  const version = await withTeam(async ({ pages, versions }) => {
    await pages.getLive(id)
    return versions.get(id, versionId)
  })
  await withLiveDocument({ userId, team }, id, async ({ doc, notify }) => {
    writeDocument(doc, version.contentJson as JSONContent)
    await withTeam(({ pages }) => pages.update(id, { title: version.title }))
    notify('meta-changed')
  }, 'restore')
  return { ok: true }
})

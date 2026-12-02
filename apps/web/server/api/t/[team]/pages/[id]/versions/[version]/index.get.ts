import { publicDocument } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'

/** A version, ready to be shown: links to pages of the team that still exist, no database rows (they have no history). */
export default defineTeamHandler(async (event, { withTeam }) => {
  const id = uuidParam(event)
  const versionId = uuidParam(event, 'version')
  return withTeam(async ({ pages, versions }) => {
    await pages.getLive(id)
    const { contentJson, ...version } = await versions.get(id, versionId)
    const live = new Map((await pages.list()).map(page => [page.id, page]))
    const content = publicDocument(contentJson as JSONContent, {
      page: (pageId) => {
        const page = live.get(pageId)
        return page ? { id: page.id, title: page.title, icon: page.icon, color: page.color } : null
      },
      database: () => null,
    })
    return { ...version, content }
  })
})

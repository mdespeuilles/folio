export default defineEventHandler(event => translateErrors(async () => {
  const { share, branch } = await requireShare(event)
  const root = branch[0]!
  if (!hasAccess(event, share)) return { locked: true as const, noindex: share.noindex, title: root.title, author: share.author }
  const { page } = getQuery(event)
  return { locked: false as const, noindex: share.noindex, rootId: root.id, page: await publicPage(share, branch, typeof page === 'string' && page ? page : root.id) }
}))

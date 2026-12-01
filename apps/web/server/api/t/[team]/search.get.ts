export default defineTeamHandler(async (event, { withTeam }) => {
  const { q } = getQuery(event)
  const query = typeof q === 'string' ? q.slice(0, 200) : ''
  const { pages, rows } = await withTeam(async scope => ({ pages: await scope.pages.search(query), rows: await scope.databases.search(query) }))
  return [...pages.map(page => ({ kind: 'page' as const, ...page })), ...rows.map(row => ({ kind: 'row' as const, ...row }))]
})

export default defineTeamHandler((event, { withTeam }) => {
  const { q } = getQuery(event)
  return withTeam(({ pages }) => pages.search(typeof q === 'string' ? q.slice(0, 200) : ''))
})

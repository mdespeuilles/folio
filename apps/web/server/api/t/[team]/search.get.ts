export default defineTeamHandler(async (event, { withTeam }) => {
  const { q } = getQuery(event)
  const query = typeof q === 'string' ? q.slice(0, 200) : ''
  const embedder = useEmbedder()
  // Computed before the transaction: the model can take a moment, a connection must not wait for it.
  const embedding = embedder && query.trim().length >= 3 ? await embedder.query(query).catch(() => null) : null
  const { pages, rows, similar } = await withTeam(async scope => ({
    pages: await scope.pages.search(query),
    rows: await scope.databases.search(query),
    similar: embedding ? await similarPages(scope, embedding, embedder!.model, { limit: 5, nearBest: true }) : [],
  }))
  const found = new Set(pages.map(page => page.id))
  return [
    ...pages.map(page => ({ kind: 'page' as const, ...page })),
    ...rows.map(row => ({ kind: 'row' as const, ...row })),
    // Pages found by meaning and not by words.
    ...similar.filter(hit => !found.has(hit.pageId)).map(hit => ({ kind: 'similar' as const, id: hit.pageId, snippet: excerpt(hit.content) })),
  ]
})

const excerpt = (content: string) => content.replace(/\s+/g, ' ').trim().slice(0, 140)

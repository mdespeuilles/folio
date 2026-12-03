/** Pages handled in a row per team before moving on to the next: a big import does not starve the other teams. */
const PAGES_PER_TEAM = 100
const BATCH = 10

/**
 * Keeps the passages of pages and their embeddings up to date, in the background.
 * Pages are written by the collab server too: the indexer compares hashes instead of listening to changes.
 */
export default defineNitroPlugin((nitro) => {
  const embedder = useEmbedder()
  if (!embedder) return
  const interval = Number(process.env.SEMANTIC_INDEX_INTERVAL_MS) || 30_000
  const database = useDatabase()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let failing = false

  async function indexTeam(teamId: string) {
    for (let done = 0; done < PAGES_PER_TEAM && !stopped;) {
      const stale = await database.withTeam(teamId, scope => scope.chunks.stale(embedder!.model, BATCH))
      if (!stale.length) return
      for (const page of stale) {
        // A blank page still gets its (empty) first passage: it marks the page as done.
        const chunks = chunkText(page.title, page.contentText)
        if (!chunks.length) chunks.push('')
        const embeddings = await embedder!.passages(page.title, chunks)
        await database.withTeam(teamId, scope => scope.chunks.replace(page.id, page.sourceHash, embedder!.model,
          chunks.map((content, index) => ({ content, embedding: embeddings[index]! }))))
        done++
      }
    }
  }

  async function pass() {
    try {
      for (const teamId of await database.teamsWithStaleChunks(embedder!.model)) {
        if (stopped) return
        await indexTeam(teamId)
      }
      if (failing) console.info('[web] semantic index: working again')
      failing = false
    }
    catch (error) {
      // Logged once, then retried quietly at each pass (model missing, database restarting…).
      if (!failing) console.error('[web] semantic index failed:', error instanceof Error ? error.message : error)
      failing = true
    }
    finally {
      if (!stopped) timer = setTimeout(pass, interval)
    }
  }

  timer = setTimeout(pass, Math.min(interval, 5_000))
  nitro.hooks.hook('close', () => {
    stopped = true
    clearTimeout(timer)
  })
})

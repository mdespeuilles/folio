/**
 * Keeps the page as it is in the history, before the person accepts a text written by the AI.
 * The collab server does it when a program connects; this one writes nothing.
 */
export default defineTeamHandler(async (event, { userId, team, withTeam }) => {
  const id = uuidParam(event)
  await withTeam(({ pages }) => pages.getLive(id))
  await withLiveDocument({ userId, team }, id, () => {}, 'ai')
  return { ok: true }
})

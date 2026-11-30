export default defineTeamHandler(async (event, { team, withTeam }) => {
  const keys = await withTeam(({ pages }) => pages.purge(uuidParam(event)))
  // After commit: a failed S3 call leaves an unreachable object, never a broken page.
  if (keys.length) await useObjectStorage().remove(team.id, keys).catch(error => console.error('[web] S3 cleanup failed', error.message))
  return { ok: true }
})

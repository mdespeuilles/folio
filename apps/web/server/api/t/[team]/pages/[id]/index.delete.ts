export default defineTeamHandler(async (event, { withTeam }) => ({ ids: await withTeam(({ pages }) => pages.trash(uuidParam(event))) }))

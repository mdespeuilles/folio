export default defineTeamHandler((event, { withTeam }) => withTeam(({ pages }) => pages.get(uuidParam(event))))

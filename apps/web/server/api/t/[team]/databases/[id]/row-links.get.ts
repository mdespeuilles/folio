export default defineTeamHandler((event, { withTeam }) => withTeam(({ databases }) => databases.rowLinks(uuidParam(event))))

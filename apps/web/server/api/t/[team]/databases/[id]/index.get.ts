export default defineTeamHandler((event, { withTeam }) => withTeam(({ databases }) => databases.get(uuidParam(event))))

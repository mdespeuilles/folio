export default defineTeamHandler((event, { withTeam }) => withTeam(({ databases }) => databases.fields(uuidParam(event))))

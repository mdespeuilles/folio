export default defineTeamHandler((_event, { withTeam }) => withTeam(({ databases }) => databases.list()))

export default defineTeamHandler((_event, { withTeam }) => withTeam(({ members }) => members.list()))

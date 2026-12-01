export default defineTeamHandler(async (_event, { userId, team, withTeam }) => withTeam(({ connections }) => connections.list(userId, canManageTeam(team.role))))

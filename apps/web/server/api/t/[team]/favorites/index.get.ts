export default defineTeamHandler((_event, { userId, withTeam }) => withTeam(({ favorites }) => favorites.list(userId)))

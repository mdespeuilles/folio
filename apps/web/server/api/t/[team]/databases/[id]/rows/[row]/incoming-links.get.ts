export default defineTeamHandler((event, { withTeam }) => withTeam(({ databases }) => databases.incomingRowLinks(uuidParam(event), uuidParam(event, 'row'))))

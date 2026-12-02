/** Whether the interface offers the AI: the key and the model stay on the server. */
export default defineTeamHandler(async () => ({ enabled: aiConfig() !== null }))

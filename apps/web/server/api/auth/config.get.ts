export default defineEventHandler(event => ({ registrationEnabled: useRuntimeConfig(event).registrationEnabled }))

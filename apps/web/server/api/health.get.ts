export default defineEventHandler(async (event) => {
  try {
    await useDatabase().ping()
    return { status: 'ok' }
  }
  catch {
    setResponseStatus(event, 503)
    return { status: 'unavailable' }
  }
})

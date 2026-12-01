import { parseHttpUrl } from '@folio/editor'
import { z } from 'zod'

const schema = z.object({ url: z.string().max(2000) })

export default defineTeamHandler(async (event) => {
  const url = parseHttpUrl((await body(event, schema)).url)
  if (!url) throw apiError(422, 'invalid_input')
  rateLimit(event, 'unfurl', 60, 60_000)
  return { preview: await unfurl(url) }
})

import { z } from 'zod'

const MAX_PAGE = 200_000

const schema = z.object({
  action: z.enum(AI_ACTIONS),
  instruction: z.string().trim().max(4000).optional(),
  selection: z.string().max(100_000).optional(),
  language: z.string().trim().max(60).optional(),
  page: z.object({ title: z.string().max(300), markdown: z.string().max(MAX_PAGE) }).optional(),
}).refine(input => (input.action === 'write' || input.action === 'custom' ? !!input.instruction : true))
  .refine(input => (input.action === 'write' || input.action === 'continue' ? true : !!input.selection?.trim()))

/** Text for the editor, streamed. Nothing reaches the page here: the person accepts it, or not. */
export default defineTeamHandler(async (event) => {
  const request = await body(event, schema)
  rateLimit(event, 'ai', 60, 60_000)
  const stream = await streamAi(event, request)
  setResponseHeaders(event, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
  return stream
})

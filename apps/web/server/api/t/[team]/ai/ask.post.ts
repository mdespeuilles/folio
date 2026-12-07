import { z } from 'zod'

const schema = z.object({
  /** The conversation, kept by the browser: earlier turns, then the question. */
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(8000) })).min(1).max(20)
    .refine(messages => messages.at(-1)?.role === 'user'),
  /** The page the person has open, read here (never sent by the browser). */
  pageId: z.uuid().optional(),
})

/**
 * Answers a question about the pages of the team, streamed. The first line is JSON: the numbered sources
 * the answer cites as [1], [2]… Then comes the answer, as plain text.
 */
export default defineTeamHandler(async (event, { withTeam }) => {
  const { messages, pageId } = await body(event, schema)
  rateLimit(event, 'ai', 60, 60_000)
  if (!aiConfig()) throw apiError(503, 'ai_disabled')
  const question = messages.at(-1)!.content
  // A follow-up (« et en 2025 ? ») is searched with the question before it.
  const query = messages.filter(message => message.role === 'user').slice(-2).map(message => message.content).join('\n').slice(0, 2000)
  const embedder = useEmbedder()
  const embedding = embedder ? await embedder.query(query).catch(() => null) : null
  const sources = await withTeam(scope => gatherSources(scope, { query: question.slice(0, 200), pageId, embedding, model: embedder?.model ?? null }))
  const answer = await streamModel(event, { system: ASSISTANT_SYSTEM, messages: assistantMessages(messages.slice(0, -1), question, sources) })
  const head = `${JSON.stringify({ sources: sources.map(({ n, id, title }) => ({ n, id, title })) })}\n`
  setResponseHeaders(event, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
  return concat(head, answer)
})

/** The sources line, then the answer as it comes. */
function concat(head: string, answer: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = answer.getReader()
  let started = false
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!started) {
        started = true
        return controller.enqueue(new TextEncoder().encode(head))
      }
      try {
        const { done, value } = await reader.read()
        if (done) controller.close()
        else controller.enqueue(value)
      }
      catch (error) { controller.error(error) }
    },
    cancel: reason => reader.cancel(reason),
  })
}

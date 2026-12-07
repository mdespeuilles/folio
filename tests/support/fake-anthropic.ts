import { createServer, type Server } from 'node:http'

export const FAKE_ANTHROPIC_KEY = 'test-key'

interface MessagesBody { model?: string, system?: { text: string }[] | string, messages?: { content: string | { type: string, text?: string }[] }[] }

const promptOf = (body: MessagesBody) => (body.messages ?? []).flatMap(message =>
  typeof message.content === 'string' ? [message.content] : message.content.map(part => part.text ?? '')).join('\n')

/**
 * Stands in for the Anthropic Messages API in the test stacks, so tests never reach the real one.
 * The answer depends on the prompt: ECHO_PROMPT sends it back, FAIL_EARLY fails before any word,
 * FAIL_LATE cuts the connection after the first words, SLOW_ANSWER takes its time.
 * The spelling fix answers one sentence, the assistant cites its first source; otherwise a short Markdown answer that quotes the instruction.
 */
export async function startFakeAnthropic(port: number): Promise<{ url: string, stop: () => Promise<void> }> {
  const server: Server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', async () => {
      if (request.headers['x-api-key'] !== FAKE_ANTHROPIC_KEY) {
        response.writeHead(401, { 'Content-Type': 'application/json' })
        return response.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }))
      }
      const body = JSON.parse(raw) as MessagesBody
      const prompt = promptOf(body)
      if (prompt.includes('FAIL_EARLY')) {
        response.writeHead(400, { 'Content-Type': 'application/json' })
        return response.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'refused by the fake' } }))
      }
      const instruction = /<instruction>\n([\s\S]*?)\n<\/instruction>/.exec(prompt)?.[1] ?? ''
      const text = prompt.includes('ECHO_PROMPT')
        ? prompt
        : prompt.startsWith('Task: Correct the spelling')
          ? 'Phrase corrigée.'
          : prompt.includes('<sources>')
            ? (prompt.includes('<source n="1"') ? 'D\'après la page **trouvée** [1].' : 'Je n\'ai rien trouvé dans les pages.')
            : `## Proposition de l'IA\n\nTexte écrit pour : **${instruction || 'la sélection'}**.`
      const chunks = text.match(/[\s\S]{1,12}/g) ?? []
      const send = (type: string, data: object) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      send('message_start', { message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } })
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      const delay = prompt.includes('SLOW_ANSWER') ? 150 : 5
      for (const [i, chunk] of chunks.entries()) {
        if (response.destroyed) return
        send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: chunk } })
        if (i === 1 && prompt.includes('FAIL_LATE')) return response.destroy()
        await new Promise(resolve => setTimeout(resolve, delay))
      }
      send('content_block_stop', { index: 0 })
      send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: chunks.length } })
      send('message_stop', {})
      response.end()
    })
  })
  await new Promise<void>(resolve => server.listen(port, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${port}/v1`,
    stop: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()) }),
  }
}

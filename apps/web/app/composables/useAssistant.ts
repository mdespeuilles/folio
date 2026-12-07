import { markdownToJson, PAGE_SCHEME, publicDocument } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'

export interface AssistantSource { n: number, id: string, title: string }
export interface AssistantMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** The pages the answer may cite, numbered as in its text. */
  sources: AssistantSource[]
  status: 'streaming' | 'done' | 'error'
  error?: string
}

/** Turns sent with a question: enough for a follow-up, not a whole day of conversation. */
const HISTORY = 12

/**
 * The side assistant: questions about the pages of the team, answered with their sources.
 * One conversation per team, kept in this tab only (nothing is stored on the server).
 */
export function useAssistant() {
  const { t } = useI18n()
  const { message } = useApiError()
  const { slug } = usePages()
  const open = useState('assistant-open', () => false)
  const conversations = useState<Record<string, AssistantMessage[]>>('assistant-conversations', () => ({}))
  const messages = computed(() => conversations.value[slug.value] ?? [])
  const busy = computed(() => messages.value.some(item => item.status === 'streaming'))
  let controller: AbortController | null = null

  async function ask(question: string, pageId?: string) {
    const text = question.trim().slice(0, 8000)
    if (!text || busy.value) return
    const team = slug.value
    const history = messages.value.filter(item => item.status === 'done' && item.content.trim()).slice(-HISTORY)
      .map(item => ({ role: item.role, content: item.content.slice(0, 8000) }))
    const list = conversations.value[team] ??= []
    list.push({ id: crypto.randomUUID(), role: 'user', content: text, sources: [], status: 'done' })
    list.push({ id: crypto.randomUUID(), role: 'assistant', content: '', sources: [], status: 'streaming' })
    // Through the reactive array, so that every change shows.
    const answer = conversations.value[team]!.at(-1)!
    const abort = new AbortController()
    controller = abort
    try {
      const response = await fetch(`/api/t/${team}/ai/ask`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
        body: JSON.stringify({ messages: [...history, { role: 'user', content: text }], ...(pageId && { pageId }) }),
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({})) as { data?: { code?: string } }
        throw Object.assign(new Error('ai'), { statusCode: response.status, data: { data: { code: data.data?.code } } })
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let head: string | null = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (head === null) {
          answer.content += value
          continue
        }
        // The first line lists the sources; the answer follows.
        head += value
        const end = head.indexOf('\n')
        if (end < 0) continue
        answer.sources = (JSON.parse(head.slice(0, end)) as { sources: AssistantSource[] }).sources
        answer.content = head.slice(end + 1)
        head = null
      }
      if (head !== null) throw new Error('ai')
      answer.status = 'done'
    }
    catch (e) {
      if (abort.signal.aborted) {
        answer.status = answer.content.trim() ? 'done' : 'error'
        if (answer.status === 'error') answer.error = t('assistant.stopped')
        return
      }
      answer.status = 'error'
      answer.error = (e as { statusCode?: number }).statusCode ? message(e) : t('errors.ai_failed')
    }
    finally {
      if (controller === abort) controller = null
    }
  }

  /** Asks the last question again, in place of the answer that failed. */
  function retry(pageId?: string) {
    const list = conversations.value[slug.value]
    const question = list?.at(-2)
    if (!list || busy.value || question?.role !== 'user') return
    list.splice(-2, 2)
    return ask(question.content, pageId)
  }

  return {
    open,
    messages,
    busy,
    ask,
    retry,
    stop: () => controller?.abort(),
    clear: () => {
      controller?.abort()
      conversations.value[slug.value] = []
    },
  }
}

/**
 * An answer as a document: [1] becomes a mention of the page it cites (its title, a link),
 * and nothing but safe content is kept (same filter as public pages).
 */
export function answerDocument(text: string, sources: AssistantSource[], page: (id: string) => { id: string, title: string, icon: string, color: string } | null): JSONContent | null {
  if (!text.trim()) return null
  const byNumber = new Map(sources.map(source => [source.n, source]))
  const linked = text.replace(/\[(\d{1,2})\](?!\()/g, (match, n: string) => {
    const source = byNumber.get(Number(n))
    return source ? `[${n}](${PAGE_SCHEME}${source.id})` : match
  })
  try {
    return publicDocument(markdownToJson(linked), { page, database: () => null })
  }
  catch {
    return null
  }
}

/** Numbers of the sources an answer cites, in their order of appearance. */
export function citedSources(text: string, sources: AssistantSource[]): AssistantSource[] {
  const cited = new Set([...text.matchAll(/\[(\d{1,2})\](?!\()/g)].map(match => Number(match[1])))
  return sources.filter(source => cited.has(source.n))
}

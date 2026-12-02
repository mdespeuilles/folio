import { importedContent, jsonToMarkdown, markdownToJson } from '@folio/editor'
import type { JSONContent } from '@tiptap/core'
import type { ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/vue-3'

export const AI_SELECTION_ACTIONS = ['improve', 'fix', 'shorten', 'lengthen', 'simplify', 'summarize', 'translate', 'continue'] as const
export type AiSelectionAction = typeof AI_SELECTION_ACTIONS[number]
export type AiAction = AiSelectionAction | 'write' | 'custom'
export const AI_ACTION_ICONS: Record<AiSelectionAction, string> = {
  improve: 'i-lucide-wand-sparkles', fix: 'i-lucide-spell-check', shorten: 'i-lucide-minimize-2', lengthen: 'i-lucide-maximize-2',
  simplify: 'i-lucide-baby', summarize: 'i-lucide-list', translate: 'i-lucide-languages', continue: 'i-lucide-pen-line',
}

/** Whether the server has a key: asked once per team. */
export function useAiEnabled() {
  const { slug } = usePages()
  const state = useState<Record<string, boolean>>('ai-enabled', () => ({}))
  watch(slug, async (team) => {
    if (!team || team in state.value) return
    const { enabled } = await $fetch<{ enabled: boolean }>(`/api/t/${team}/ai`).catch(() => ({ enabled: false }))
    state.value = { ...state.value, [team]: enabled }
  }, { immediate: true })
  return computed(() => !!state.value[slug.value])
}

/** End of the block that holds a position: in the page itself, or in a column. */
function blockEnd($pos: ResolvedPos): number {
  for (let depth = $pos.depth; depth > 0; depth--) {
    if (depth === 1 || $pos.node(depth - 1).type.name === 'column') return $pos.after(depth)
  }
  return $pos.pos
}

const unwrap = (text: string) => /^```(?:markdown|md)?\n([\s\S]*?)(?:\n```\s*)?$/.exec(text.trim())?.[1] ?? text

/**
 * The AI panel of a page: it writes where the cursor was, or works on the selected text.
 * Nothing reaches the document before « Accepter » or « Insérer en dessous ».
 */
export function useAiWriter(editor: Editor, options: { team: string, pageId: string }) {
  const { t } = useI18n()
  const { message } = useApiError()
  const { byId } = usePages()

  const state = reactive({
    open: false,
    mode: 'write' as 'write' | 'selection',
    /** What the answer replaces; kept in step with every change, other tabs included. */
    from: 0,
    to: 0,
    /** Where « Insérer en dessous » puts it. */
    below: 0,
    instruction: '',
    language: '',
    lastAction: null as AiAction | null,
    output: '',
    status: 'idle' as 'idle' | 'streaming' | 'done' | 'error',
    error: '',
  })
  let controller: AbortController | null = null

  const follow = ({ transaction }: { transaction: Transaction }) => {
    if (!state.open || !transaction.docChanged) return
    state.from = transaction.mapping.map(state.from, -1)
    state.to = transaction.mapping.map(state.to, 1)
    state.below = transaction.mapping.map(state.below, 1)
  }
  editor.on('transaction', follow)
  // The selection stays visible while the panel has the focus.
  const highlightKey = new PluginKey('aiTarget')
  editor.registerPlugin(new Plugin({
    key: highlightKey,
    props: {
      decorations: (editorState) => {
        if (!state.open || state.mode !== 'selection' || state.from >= state.to) return null
        const to = Math.min(state.to, editorState.doc.content.size)
        return DecorationSet.create(editorState.doc, [Decoration.inline(state.from, to, { class: 'ai-target' })])
      },
    },
  }))
  watch(() => [state.open, state.from, state.to], () => { if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(highlightKey, true)) })
  onBeforeUnmount(() => {
    editor.off('transaction', follow)
    controller?.abort()
  })

  const preview = computed<JSONContent | null>(() => {
    if (!state.output.trim()) return null
    try { return markdownToJson(unwrap(state.output)) }
    catch { return null }
  })

  function reset() {
    controller?.abort()
    controller = null
    Object.assign(state, { instruction: '', language: '', lastAction: null, output: '', status: 'idle', error: '' })
  }

  /** On an empty line, the answer takes its place; elsewhere it goes below the block. */
  function openWrite() {
    reset()
    const { $from } = editor.state.selection
    const empty = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0 && $from.depth >= 1
    const end = blockEnd($from)
    Object.assign(state, { open: true, mode: 'write', from: empty ? $from.before() : end, to: empty ? $from.after() : end, below: end })
  }

  function openSelection(action?: AiSelectionAction) {
    reset()
    const { from, to, $to } = editor.state.selection
    Object.assign(state, { open: true, mode: 'selection', from, to, below: blockEnd($to) })
    if (action && action !== 'translate') run(action)
  }

  function selectionMarkdown(): string {
    const slice = editor.state.doc.slice(state.from, state.to)
    const content = slice.content.toJSON() as JSONContent[] | null
    if (!content?.length) return ''
    const first = slice.content.firstChild
    return jsonToMarkdown({ type: 'doc', content: first?.isInline ? [{ type: 'paragraph', content }] : content }).trim()
  }

  async function run(action: AiAction) {
    controller?.abort()
    const abort = new AbortController()
    controller = abort
    Object.assign(state, { lastAction: action, output: '', status: 'streaming', error: '' })
    const page = byId.value.get(options.pageId)
    const body = {
      action,
      ...(state.instruction.trim() && (action === 'write' || action === 'custom') && { instruction: state.instruction.trim() }),
      ...(state.mode === 'selection' && { selection: selectionMarkdown() }),
      ...(action === 'translate' && { language: state.language.trim() || t('ai.defaultLanguage') }),
      page: { title: page?.title ?? '', markdown: jsonToMarkdown(editor.getJSON()).slice(0, 200_000) },
    }
    try {
      const response = await fetch(`/api/t/${options.team}/ai/complete`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: abort.signal,
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({})) as { data?: { code?: string } }
        throw Object.assign(new Error('ai'), { statusCode: response.status, data: { data: { code: data.data?.code } } })
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (controller === abort) state.output += value
      }
      if (controller === abort) state.status = 'done'
    }
    catch (e) {
      if (abort.signal.aborted) return
      Object.assign(state, { status: 'error', error: (e as { statusCode?: number }).statusCode ? message(e) : t('errors.ai_failed') })
    }
  }

  function retry() {
    if (state.lastAction) run(state.lastAction)
  }

  /** Keeps the page in the history first, then writes: undo (Ctrl Z) also brings it back. */
  async function write(where: 'replace' | 'below') {
    if (!preview.value || state.status !== 'done') return
    let content: JSONContent
    try { content = importedContent(preview.value) }
    catch {
      Object.assign(state, { status: 'error', error: t('errors.ai_failed') })
      return
    }
    await $fetch(`/api/t/${options.team}/pages/${options.pageId}/versions/checkpoint`, { method: 'POST' }).catch(() => {})
    const blocks = content.content ?? []
    const single = blocks.length === 1 && blocks[0]!.type === 'paragraph'
    const inline = state.mode === 'selection' && where === 'replace' && single && editor.state.doc.resolve(state.from).sameParent(editor.state.doc.resolve(state.to))
    const range = where === 'replace' ? { from: state.from, to: state.to } : state.below
    editor.chain().focus().insertContentAt(range, inline ? (blocks[0]!.content ?? []) : blocks).run()
    close()
  }

  function close() {
    reset()
    state.open = false
    // Not `commands.focus`: it waits for the next frame, and keys typed meanwhile would be lost.
    if (!editor.isDestroyed) editor.view.focus()
  }

  return { state, preview, openWrite, openSelection, run, retry, accept: () => write('replace'), insertBelow: () => write('below'), close }
}

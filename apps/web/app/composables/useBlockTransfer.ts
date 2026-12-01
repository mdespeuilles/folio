import { appendBlocks, type BlockRange, blocksOf, deleteBlocks } from '@folio/editor'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/vue-3'

/** Editor of the open page, for what happens outside of it (sidebar, modals). */
export const useActiveEditor = () => useNuxtApp().$activeEditor as ShallowRef<{ editor: Editor, pageId: string } | null>

const TIMEOUT_MS = 15_000

/** Moves blocks to another page. They leave this one only once the server has them in the other: a failure can never lose them. */
export function useBlockTransfer() {
  const { t } = useI18n()
  const toast = useToast()
  const config = useRuntimeConfig()
  const { slug, byId } = usePages()
  const { show } = useApiError()

  async function moveBlocks(editor: Editor, ranges: BlockRange[], pageId: string) {
    const blocks = blocksOf(editor, ranges)
    if (!blocks.length) return
    const team = slug.value
    const before = snapshot(editor, ranges)
    const target = openPageDocument(team, pageId, config.public.collabUrl)
    try {
      await settled([target.synced, target.readOnly, target.status], () => target.synced.value || ['denied', 'outdated'].includes(target.status.value))
      if (!target.synced.value || target.readOnly.value) throw new Error('refused')
      appendBlocks(target.doc, blocks)
      await settled([target.status], () => target.status.value === 'saved' && !target.provider.hasUnsyncedChanges)
    }
    catch {
      show({ data: { data: { code: 'move_failed' } } })
      return
    }
    finally { target.release() }
    // Positions may have changed meanwhile: the blocks are found again by id. One edited during the move also stays here.
    if (!editor.isDestroyed) {
      const { unchanged, changed } = findAgain(editor, before)
      if (unchanged.length) deleteBlocks(editor, unchanged)
      if (changed) show({ data: { data: { code: 'move_changed' } } })
    }
    toast.add({
      title: t('editor.move.done', { title: byId.value.get(pageId)?.title || t('page.untitled') }, blocks.length), icon: 'i-lucide-check', color: 'success',
      actions: [{ label: t('editor.move.open'), color: 'neutral', variant: 'outline', onClick: () => { navigateTo(`/t/${team}/p/${pageId}`) } }],
    })
  }
  return { moveBlocks }
}

function settled(sources: Ref[], ready: () => boolean): Promise<void> {
  if (ready()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { stop(); reject(new Error('timeout')) }, TIMEOUT_MS)
    const stop = watch(sources, () => {
      if (!ready()) return
      clearTimeout(timer)
      stop()
      resolve()
    }, { flush: 'sync' })
  })
}

/** Dragged or selected blocks, by id. */
function snapshot(editor: Editor, ranges: BlockRange[]): Map<string, PMNode> {
  const nodes = new Map<string, PMNode>()
  for (const { from, to } of ranges) editor.state.doc.slice(from, to).content.forEach((node) => { if (node.attrs.id) nodes.set(node.attrs.id, node) })
  return nodes
}

function findAgain(editor: Editor, before: Map<string, PMNode>) {
  const unchanged: BlockRange[] = []
  let changed = false
  editor.state.doc.descendants((node, pos) => {
    const old = before.get(node.attrs.id)
    if (!old) return true
    if (old.eq(node)) unchanged.push({ from: pos, to: pos + node.nodeSize })
    else changed = true
    return false
  })
  return { unchanged, changed }
}

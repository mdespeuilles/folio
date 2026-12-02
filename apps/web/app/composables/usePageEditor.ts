import { createUploads, type EditorContext, SmartPaste, vueNodeViews } from '@folio/editor/vue'
import { deleteBlocks, duplicateBlocks, Folding, schemaExtensions, selectedBlocks, YDOC_FIELD } from '@folio/editor'
import { Extension } from '@tiptap/core'
import { Collaboration } from '@tiptap/extension-collaboration'
import { NodeRange, isNodeRangeSelection } from '@tiptap/extension-node-range'
import { Placeholder } from '@tiptap/extensions'
import type { ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/vue-3'
import type * as Y from 'yjs'
import { MentionMenu, type MentionMenuState } from '~/utils/mention-menu'
import { SideDrop } from '~/utils/side-drop'
import { SlashMenu, type SlashMenuState } from '~/utils/slash-menu'

/** Multi-block selection: Shift+arrows at the edge of a block, Ctrl+A twice, Esc to leave. */
const BlockSelection = NodeRange.extend({
  addKeyboardShortcuts() {
    const parent = this.parent?.() ?? {}
    const extend = (key: 'Shift-ArrowUp' | 'Shift-ArrowDown', dir: 'up' | 'down') => (props: { editor: Editor }) => {
      const { state, view } = props.editor
      if (!isNodeRangeSelection(state.selection) && state.selection instanceof TextSelection) {
        const { $from, $to } = state.selection
        if (!$from.sameParent($to) || !view.endOfTextblock(dir)) return false
      }
      return (parent[key] as unknown as ((p: { editor: Editor }) => boolean))(props)
    }
    return {
      ...parent,
      'Shift-ArrowUp': extend('Shift-ArrowUp', 'up') as never,
      'Shift-ArrowDown': extend('Shift-ArrowDown', 'down') as never,
      'Mod-a': ((props: { editor: Editor }) => {
        const { $from, from, to } = props.editor.state.selection
        const covers = !$from.parent.isTextblock || (from <= $from.start() && to >= $from.end())
        if (!covers) return props.editor.commands.setTextSelection({ from: $from.start(), to: $from.end() })
        return (parent['Mod-a'] as unknown as ((p: { editor: Editor }) => boolean))(props)
      }) as never,
      'Escape': () => {
        const { selection } = this.editor.state
        if (!isNodeRangeSelection(selection)) return false
        return this.editor.commands.setTextSelection(TextSelection.near(selection.$to, -1).to)
      },
      'Mod-d': () => {
        duplicateBlocks(this.editor, selectedBlocks(this.editor))
        return true
      },
      'Delete': () => {
        if (!isNodeRangeSelection(this.editor.state.selection)) return false
        deleteBlocks(this.editor, selectedBlocks(this.editor))
        return true
      },
      'Backspace': () => {
        if (!isNodeRangeSelection(this.editor.state.selection)) return false
        deleteBlocks(this.editor, selectedBlocks(this.editor))
        return true
      },
    }
  },
}).configure({ key: 'Mod' })

export function usePageEditor(options: { team: string, pageId: string, doc: Y.Doc, editable: boolean, slash: SlashMenuState, mentions: MentionMenuState, onEscapeTop: () => void, onMoveBlocks: () => void, askAi: () => boolean }) {
  const { t } = useI18n()
  const { show } = useApiError()
  const uploads = createUploads()
  const progress = reactive(new Map<string, number>())
  const { slug, byId, list, create } = usePages()
  const { members } = useMembers()
  const databases = useDatabases()
  const creating = reactive(new Set<string>())
  const base = `/api/t/${options.team}`

  function findBlock(id: string): { pos: number, size: number, type: string } | null {
    let found: { pos: number, size: number, type: string } | null = null
    editor.state.doc.descendants((node, pos) => {
      if (node.attrs.id === id) found = { pos, size: node.nodeSize, type: node.type.name }
      return !found
    })
    return found
  }

  async function uploadFile(blockId: string, file: File): Promise<boolean> {
    uploads.set(blockId, file)
    progress.set(blockId, 0)
    const imageOnly = findBlock(blockId)?.type === 'image'
    try {
      const fileId = await uploadPageFile(options.team, options.pageId, file, { imageOnly, onProgress: ratio => progress.set(blockId, ratio) })
      const block = editor.isDestroyed ? null : findBlock(blockId)
      if (block) {
        const values = {
          image: { fileId, sourceUrl: null },
          file: { fileId, name: file.name || null, size: file.size, mime: file.type || null },
          embed: { fileId, name: file.name || null, url: null },
        }[block.type]
        const { tr } = editor.state
        for (const [key, value] of Object.entries(values ?? {})) tr.setNodeAttribute(block.pos, key, value)
        editor.view.dispatch(tr)
      }
      return true
    }
    catch (e) {
      show(e)
      return false
    }
    finally { uploads.delete(blockId); progress.delete(blockId) }
  }

  /** End of the block that contains a position: in the page itself, or in a column. */
  function blockEnd($pos: ResolvedPos): number {
    for (let depth = $pos.depth; depth > 0; depth--) {
      if (depth === 1 || $pos.node(depth - 1).type.name === 'column') return $pos.after(depth)
    }
    return $pos.pos
  }

  function insertFiles(files: File[], pos?: number) {
    let at = pos ?? blockEnd(editor.state.selection.$from)
    for (const file of files) {
      const id = crypto.randomUUID()
      const type = isImageType(file.type) ? 'image' : isVideoType(file.type) ? 'embed' : 'file'
      uploads.set(id, file)
      editor.commands.insertContentAt(at, { type, attrs: { id } }, { updateSelection: false })
      const block = findBlock(id)
      at = block ? block.pos + block.size : at
      uploadFile(id, file)
    }
  }

  async function createDatabase(blockId: string) {
    creating.add(blockId)
    try {
      const { id } = await databases.create(options.pageId)
      const block = editor.isDestroyed ? null : findBlock(blockId)
      if (block) editor.view.dispatch(editor.state.tr.setNodeAttribute(block.pos, 'databaseId', id))
    }
    catch (e) {
      const block = editor.isDestroyed ? null : findBlock(blockId)
      if (block) editor.view.dispatch(editor.state.tr.delete(block.pos, block.pos + block.size))
      show(e)
    }
    finally { creating.delete(blockId) }
  }

  async function createSubpage(blockId: string) {
    try {
      const page = await create({ parentId: options.pageId })
      const block = editor.isDestroyed ? null : findBlock(blockId)
      if (block) editor.view.dispatch(editor.state.tr.setNodeAttribute(block.pos, 'pageId', page.id))
      await navigateTo(`/t/${slug.value}/p/${page.id}`)
    }
    catch (e) {
      const block = editor.isDestroyed ? null : findBlock(blockId)
      if (block) editor.view.dispatch(editor.state.tr.delete(block.pos, block.pos + block.size))
      show(e)
    }
  }

  /** Images pasted from elsewhere are copied to our storage; what cannot be read stays as a placeholder with its address. */
  function importPastedImages() {
    const pending: { id: string, url: string }[] = []
    editor.state.doc.descendants((node) => {
      const { id, sourceUrl } = node.attrs
      if (node.type.name === 'image' && sourceUrl && id && !uploads.has(id)) pending.push({ id, url: sourceUrl })
    })
    for (const { id, url } of pending) {
      fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then(response => (response.ok ? response.blob() : null))
        .then((blob) => {
          if (blob && isImageType(blob.type)) return uploadFile(id, new File([blob], 'image', { type: blob.type }))
        })
        .catch(() => {})
    }
  }

  const foldsKey = `folio:folds:${options.pageId}`
  function readFolds(): string[] {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(foldsKey) ?? '[]')
      return Array.isArray(value) ? value.filter(id => typeof id === 'string') : []
    }
    catch { return [] }
  }
  function writeFolds(folded: string[]) {
    try {
      if (folded.length) localStorage.setItem(foldsKey, JSON.stringify(folded))
      else localStorage.removeItem(foldsKey)
    }
    catch { /* storage unavailable: folds last as long as the page */ }
  }

  const droppedFiles = (data: DataTransfer | null) => [...data?.files ?? []]

  const HostBehaviour = Extension.create({
    name: 'hostBehaviour',
    addKeyboardShortcuts: () => ({
      'Mod-Shift-p': () => { options.onMoveBlocks(); return true },
      // Space on an empty line of the page asks the AI, as in the block menu.
      'Space': ({ editor: e }) => {
        const { $from, empty } = e.state.selection
        if (!empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0) return false
        return options.askAi()
      },
      'ArrowUp': ({ editor: e }) => {
        const { $from, empty } = e.state.selection
        if (!empty || $from.depth > 1 || $from.index(0) > 0 || !e.view.endOfTextblock('up')) return false
        options.onEscapeTop()
        return true
      },
    }),
    addProseMirrorPlugins: () => [new Plugin({
      key: new PluginKey('hostBehaviour'),
      props: {
        handlePaste(_view, event) {
          const files = droppedFiles(event.clipboardData)
          const hasText = event.clipboardData?.types.includes('text/html') || event.clipboardData?.types.includes('text/plain')
          if (files.length && !hasText && options.editable) { insertFiles(files); return true }
          setTimeout(() => { if (!editor.isDestroyed) importPastedImages() })
          return false
        },
        handleDrop(view, event, _slice, moved) {
          const files = droppedFiles(event.dataTransfer)
          if (moved || !files.length) return false
          event.preventDefault()
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
          const $pos = at ? view.state.doc.resolve(at.pos) : null
          insertFiles(files, $pos?.depth ? blockEnd($pos) : at?.pos)
          return true
        },
        handleClick(_view, _pos, event) {
          const link = (event.target as HTMLElement).closest('a[href]')
          if (!link || !(event.ctrlKey || event.metaKey)) return false
          window.open((link as HTMLAnchorElement).href, '_blank', 'noopener,noreferrer')
          return true
        },
      },
    })],
  })

  const editor = new Editor({
    editable: options.editable,
    editorProps: { attributes: { 'class': 'folio-doc', 'role': 'textbox', 'aria-multiline': 'true', 'aria-label': t('editor.label') } },
    extensions: [
      ...schemaExtensions(vueNodeViews({ resizeColumns: t('editor.columns.resize'), quoteSource: t('editor.quote.source'), quotePlaceholder: t('editor.quote.placeholder') })),
      Collaboration.configure({ document: options.doc, field: YDOC_FIELD }),
      SmartPaste,
      SideDrop,
      Folding.configure({
        initial: readFolds(), labels: { fold: t('editor.fold.fold'), unfold: t('editor.fold.unfold') },
        onChange: folded => writeFolds(folded),
      }),
      HostBehaviour,
      BlockSelection,
      SlashMenu.configure({ state: options.slash, host: { createSubpage, createDatabase, askAi: () => { options.askAi() } } }),
      MentionMenu.configure({ state: options.mentions }),
      Placeholder.configure({
        includeChildren: true,
        showOnlyCurrent: true,
        placeholder: ({ node }) => {
          if (node.type.name === 'heading') return t('editor.placeholder.heading', { level: node.attrs.level })
          if (node.type.name === 'detailsSummary') return t('editor.placeholder.details')
          return node.type.name === 'paragraph' ? t('editor.placeholder.paragraph') : ''
        },
      }),
    ],
  })

  const context: EditorContext = {
    fileUrl: (id, download) => `${base}/files/${id}${download ? '?download' : ''}`,
    uploadFile,
    uploads,
    progress,
    acceptedImages: IMAGE_TYPES.join(','),
    acceptedVideos: VIDEO_TYPES.join(','),
    team: options.team,
    currentPageId: options.pageId,
    databases: databases.list,
    creating,
    page: id => byId.value.get(id),
    searchPages: query => list.value.filter(page => normalizeText(page.title || t('page.untitled')).includes(normalizeText(query.trim()))),
    pageHref: id => `/t/${options.team}/p/${id}`,
    openPage: (id) => { navigateTo(`/t/${options.team}/p/${id}`) },
    memberName: id => members.value.find(member => member.id === id)?.name,
    unfurl: url => $fetch<{ preview: { title: string, description: string } | null }>(`${base}/unfurl`, { method: 'POST', body: { url } }).then(({ preview }) => preview, () => null),
  }
  return { editor, context, importPastedImages }
}

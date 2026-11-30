import { createUploads, type EditorContext, SmartPaste, vueNodeViews } from '@folio/editor/vue'
import { deleteBlocks, duplicateBlocks, schemaExtensions, selectedBlocks, YDOC_FIELD } from '@folio/editor'
import { Extension } from '@tiptap/core'
import { Collaboration } from '@tiptap/extension-collaboration'
import { NodeRange, isNodeRangeSelection } from '@tiptap/extension-node-range'
import { Placeholder } from '@tiptap/extensions'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Editor } from '@tiptap/vue-3'
import type * as Y from 'yjs'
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

const IMAGE_TYPE_SET = new Set<string>(IMAGE_TYPES)

export function usePageEditor(options: { team: string, pageId: string, doc: Y.Doc, editable: boolean, slash: SlashMenuState, onEscapeTop: () => void }) {
  const { t } = useI18n()
  const { show } = useApiError()
  const uploads = createUploads()
  const base = `/api/t/${options.team}`

  async function sendFile(file: File): Promise<string> {
    if (!IMAGE_TYPE_SET.has(file.type)) throw Object.assign(new Error('type'), { data: { data: { code: 'unsupported_image' } } })
    if (file.size > MAX_FILE_SIZE) throw Object.assign(new Error('size'), { data: { data: { code: 'file_too_large' } } })
    const { id, uploadUrl } = await $fetch<{ id: string, uploadUrl: string }>(`${base}/files`, {
      method: 'POST', body: { pageId: options.pageId, filename: file.name || 'image', mime: file.type, size: file.size },
    })
    const response = await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } })
    if (!response.ok) throw Object.assign(new Error('upload'), { data: { data: { code: 'upload_failed' } } })
    await $fetch(`${base}/files/${id}/confirm`, { method: 'POST' })
    return id
  }

  function findBlock(id: string): { pos: number } | null {
    let found: { pos: number } | null = null
    editor.state.doc.descendants((node, pos) => {
      if (node.attrs.id === id) found = { pos }
      return !found
    })
    return found
  }

  async function uploadImage(blockId: string, file: File): Promise<boolean> {
    uploads.set(blockId, file)
    try {
      const fileId = await sendFile(file)
      const block = editor.isDestroyed ? null : findBlock(blockId)
      if (block) {
        const { tr } = editor.state
        tr.setNodeAttribute(block.pos, 'fileId', fileId).setNodeAttribute(block.pos, 'sourceUrl', null)
        editor.view.dispatch(tr)
      }
      return true
    }
    catch (e) {
      show(e)
      return false
    }
    finally { uploads.delete(blockId) }
  }

  function insertImages(files: File[], pos?: number) {
    let at = pos ?? (() => {
      const { $from } = editor.state.selection
      return $from.depth ? $from.after(1) : $from.pos
    })()
    for (const file of files) {
      const id = crypto.randomUUID()
      uploads.set(id, file)
      editor.commands.insertContentAt(at, { type: 'image', attrs: { id } }, { updateSelection: false })
      at = (findBlock(id)?.pos ?? at) + 2
      uploadImage(id, file)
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
          if (blob && IMAGE_TYPE_SET.has(blob.type)) return uploadImage(id, new File([blob], 'image', { type: blob.type }))
        })
        .catch(() => {})
    }
  }

  const imageFiles = (data: DataTransfer | null) => [...data?.files ?? []].filter(file => file.type.startsWith('image/'))

  const HostBehaviour = Extension.create({
    name: 'hostBehaviour',
    addKeyboardShortcuts: () => ({
      ArrowUp: ({ editor: e }) => {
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
          const files = imageFiles(event.clipboardData)
          const hasText = event.clipboardData?.types.includes('text/html') || event.clipboardData?.types.includes('text/plain')
          if (files.length && !hasText) { insertImages(files); return true }
          setTimeout(() => { if (!editor.isDestroyed) importPastedImages() })
          return false
        },
        handleDrop(view, event, _slice, moved) {
          const files = imageFiles(event.dataTransfer)
          if (moved || !files.length) return false
          event.preventDefault()
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
          const $pos = at ? view.state.doc.resolve(at.pos) : null
          insertImages(files, $pos?.depth ? $pos.after(1) : at?.pos)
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
      ...schemaExtensions(vueNodeViews()),
      Collaboration.configure({ document: options.doc, field: YDOC_FIELD }),
      SmartPaste,
      HostBehaviour,
      BlockSelection,
      SlashMenu.configure({ state: options.slash }),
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

  const context: EditorContext = { fileUrl: id => `${base}/files/${id}`, uploadImage, uploads, acceptedImages: IMAGE_TYPES.join(',') }
  return { editor, context }
}

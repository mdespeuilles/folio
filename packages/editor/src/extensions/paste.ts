import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { looksLikeMarkdown, markdownToJson } from '../markdown.ts'
import { normalizePastedHtml } from '../paste.ts'

/** Notion, Google Docs, Markdown and plain text clipboards. */
export const SmartPaste = Extension.create({
  name: 'smartPaste',
  addProseMirrorPlugins() {
    const { editor } = this
    return [new Plugin({
      key: new PluginKey('smartPaste'),
      props: {
        transformPastedHTML: html => normalizePastedHtml(html),
        handlePaste(_view, event) {
          const data = event.clipboardData
          if (!data || data.types.includes('text/html') || editor.isActive('codeBlock')) return false
          const text = data.getData('text/plain')
          if (!text || !looksLikeMarkdown(text)) return false
          return editor.chain().insertContent(markdownToJson(text).content ?? []).scrollIntoView().run()
        },
      },
    })]
  },
})

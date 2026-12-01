import { mergeAttributes, Node } from '@tiptap/core'
import { lineStart } from './line-start.ts'

export const CALLOUT_VARIANTS = ['info', 'warning', 'tip', 'danger'] as const
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number]

/** Markdown form: GitHub alerts, readable in any Markdown viewer. */
const TO_ALERT: Record<CalloutVariant, string> = { info: 'NOTE', warning: 'WARNING', tip: 'TIP', danger: 'CAUTION' }
const FROM_ALERT: Record<string, CalloutVariant> = { NOTE: 'info', IMPORTANT: 'info', WARNING: 'warning', TIP: 'tip', CAUTION: 'danger' }
const toVariant = (value: unknown): CalloutVariant => (CALLOUT_VARIANTS.includes(value as CalloutVariant) ? value as CalloutVariant : 'info')

const toIcon = (value: string | null) => (value && /^[a-z0-9-]{1,40}$/.test(value) ? value : null)

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: { setCallout: (variant: CalloutVariant) => ReturnType, unsetCallout: () => ReturnType }
  }
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({
    variant: {
      default: 'info',
      parseHTML: (el: HTMLElement) => toVariant(el.getAttribute('data-callout')),
      renderHTML: (attrs: Record<string, unknown>) => ({ 'data-callout': attrs.variant }),
    },
    /** Lucide icon name; null shows the icon of the variant. Not part of the Markdown form. */
    icon: {
      default: null,
      parseHTML: (el: HTMLElement) => toIcon(el.getAttribute('data-icon')),
      renderHTML: (attrs: Record<string, unknown>) => (attrs.icon ? { 'data-icon': attrs.icon } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes), 0],
  addCommands() {
    return {
      setCallout: variant => ({ commands, editor }) =>
        editor.isActive(this.name) ? commands.updateAttributes(this.name, { variant }) : commands.wrapIn(this.name, { variant }),
      unsetCallout: () => ({ commands }) => commands.lift(this.name),
    }
  },
  addKeyboardShortcuts() {
    return {
      // Enter on a trailing empty paragraph leaves the callout.
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        const parent = $from.node(-1)
        if (!empty || parent?.type.name !== this.name || $from.parent.content.size > 0) return false
        if ($from.index(-1) !== parent.childCount - 1 || parent.childCount === 1) return false
        return editor.commands.lift(this.name)
      },
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection
        if (!empty || $from.parentOffset > 0 || $from.node(-1)?.type.name !== this.name || $from.index(-1) > 0) return false
        return editor.commands.lift(this.name)
      },
    }
  },
  markdownTokenName: 'callout',
  markdownTokenizer: {
    name: 'callout',
    level: 'block',
    start: lineStart(/ {0,3}> ?\[!/),
    tokenize(src, _tokens, lexer) {
      const match = /^ {0,3}> ?\[!(NOTE|IMPORTANT|WARNING|TIP|CAUTION)\][^\S\n]*(?:\n|$)((?: {0,3}>[^\n]*(?:\n|$))*)/i.exec(src)
      if (!match) return undefined
      const body = match[2]!.replace(/^ {0,3}> ?/gm, '')
      return { type: 'callout', raw: match[0], variant: FROM_ALERT[match[1]!.toUpperCase()], tokens: lexer.blockTokens(body) }
    },
  },
  parseMarkdown: (token, h) => {
    const content = h.parseChildren(token.tokens ?? [])
    return h.createNode('callout', { variant: token.variant }, content.length ? content : [{ type: 'paragraph' }])
  },
  renderMarkdown: (node, h) => {
    const body = h.renderChildren(node.content ?? [], '\n\n')
    const quoted = body.split('\n').map(line => (line ? `> ${line}` : '>')).join('\n')
    return `> [!${TO_ALERT[toVariant(node.attrs?.variant)]}]\n${quoted}`
  },
})

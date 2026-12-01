import type { MarkdownToken } from '@tiptap/core'
import { lineStart } from './line-start.ts'

/**
 * Markdown form of the blocks that stand for a link: an ordinary link alone on its line,
 * whose title says which block it is: `[Report.pdf](folio-file:<id> "folio:file size=1200")`.
 */
export interface LinkBlockToken { text: string, href: string, data: Record<string, string>, detail: string }

const escapeText = (text: string) => text.replace(/\s+/g, ' ').replace(/[[\]\\]/g, '\\$&')
const unescapeText = (text: string) => text.replace(/\\([[\]\\])/g, '$1')

export function renderLinkBlock(kind: string, link: { text: string, href: string, data?: Record<string, unknown>, detail?: string }): string {
  const data = Object.entries(link.data ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== '').map(([key, value]) => ` ${key}=${String(value)}`).join('')
  const detail = link.detail ? ` | ${link.detail.replace(/\s+/g, ' ').replaceAll('"', '”')}` : ''
  return `[${escapeText(link.text)}](${link.href.replace(/[()\s<>]/g, char => encodeURIComponent(char).replace('(', '%28').replace(')', '%29'))} "folio:${kind}${data}${detail}")`
}

export const linkBlockTokenizer = (name: string, kind: string) => ({
  name,
  level: 'block' as const,
  start: lineStart(new RegExp(`\\[[^\\n]*"folio:${kind}`)),
  tokenize(src: string) {
    const match = new RegExp(`^\\[((?:\\\\.|[^\\]\\\\\\n])*)\\]\\(([^()\\s]*) "folio:${kind}((?: [a-z]+=[^\\s"|]+)*)(?: \\| ([^"\\n]*))?"\\)[^\\S\\n]*(?:\\n|$)`).exec(src)
    if (!match) return undefined
    const data = Object.fromEntries((match[3] ?? '').trim().split(' ').filter(Boolean).map(pair => pair.split('=') as [string, string]))
    return { type: name, raw: match[0], text: unescapeText(match[1]!), href: match[2]!, data, detail: match[4] ?? '' }
  },
})

export const linkToken = (token: MarkdownToken) => token as unknown as LinkBlockToken

export const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)

/** Attribute mirrored in a `data-*` HTML attribute. */
export const dataAttribute = <T>(attr: string, html: string, parse: (value: string | null) => T) => ({
  default: null as T | null,
  parseHTML: (el: HTMLElement) => parse(el.getAttribute(html)),
  renderHTML: (attrs: Record<string, unknown>) => (attrs[attr] === null || attrs[attr] === undefined ? {} : { [html]: attrs[attr] }),
})
export const asText = (value: string | null) => value || null
export const asUuid = (value: string | null) => (isUuid(value) ? value : null)

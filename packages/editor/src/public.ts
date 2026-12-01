import type { JSONContent } from '@tiptap/core'
import { COLOR_TOKENS } from './colors.ts'
import { parseCrop, parseImageWidth } from './crop.ts'
import { parseHttpUrl } from './embed.ts'
import { isIsoDate } from './extensions/pages.ts'

export interface PublicPageRef { id: string, title: string, icon: string, color: string }
export interface PublicResolver<Database> {
  /** Null for a page the visitor cannot open: neither its title nor its id may leave. */
  page: (id: string) => PublicPageRef | null
  database: (id: string) => Database | null
}

const BLOCK = ['blockColor', 'blockBackground']
/** Everything a visitor receives. What is not listed never leaves the server. */
const ATTRS: Record<string, string[]> = {
  doc: [], paragraph: BLOCK, heading: ['level', ...BLOCK], blockquote: ['source', ...BLOCK], bulletList: BLOCK, orderedList: ['start', ...BLOCK], listItem: BLOCK, taskList: BLOCK, taskItem: ['checked', ...BLOCK],
  details: BLOCK, detailsSummary: [], detailsContent: [], callout: ['variant', 'icon', ...BLOCK], codeBlock: ['language'], equation: ['latex'], horizontalRule: [], hardBreak: [],
  image: ['fileId', 'width', 'crop'], file: ['fileId', 'name', 'size', 'mime'], bookmark: ['url', 'title', 'description'], embed: ['url', 'fileId', 'name'],
  columns: [], column: ['width'], table: [], tableRow: [], tableHeader: ['colspan', 'rowspan', 'colwidth', 'align'], tableCell: ['colspan', 'rowspan', 'colwidth', 'align'], tableOfContents: [],
}
const MARKS: Record<string, string[]> = { bold: [], italic: [], underline: [], strike: [], code: [], link: ['href'], textColor: ['color'], highlight: ['color'] }
const SAFE_HREF = /^(?:https?:|mailto:|tel:)/i
const ENUMS: Record<string, readonly unknown[]> = { blockColor: COLOR_TOKENS, blockBackground: COLOR_TOKENS, color: COLOR_TOKENS, variant: ['info', 'warning', 'tip', 'danger'], align: ['left', 'center', 'right'], level: [1, 2, 3] }

function attribute(name: string, value: unknown): unknown {
  if (value === null || value === undefined) return undefined
  if (ENUMS[name]) return ENUMS[name].includes(value) ? value : undefined
  if (name === 'url') return parseHttpUrl(value)?.href
  if (name === 'crop') return parseCrop(value) ? value : undefined
  if (name === 'icon') return typeof value === 'string' && /^[a-z0-9-]{1,40}$/.test(value) ? value : undefined
  if (name === 'colwidth') return Array.isArray(value) && value.every(item => typeof item === 'number') ? value : undefined
  return ['string', 'number', 'boolean'].includes(typeof value) ? value : undefined
}
const pick = (names: string[], attrs: Record<string, unknown> | undefined) =>
  Object.fromEntries(names.map(name => [name, attribute(name, attrs?.[name])]).filter(([, value]) => value !== undefined))

/** The document as a visitor may see it. Private pages, people's ids and external images stay inside. */
export function publicDocument<Database>(doc: JSONContent, resolve: PublicResolver<Database>): JSONContent {
  const convert = (node: JSONContent): JSONContent | null => {
    const { type = '', attrs } = node
    if (type === 'text') {
      const marks = (node.marks ?? []).flatMap((mark) => {
        const names = MARKS[mark.type]
        if (!names) return []
        if (mark.type === 'link') return SAFE_HREF.test(String(mark.attrs?.href ?? '')) ? [{ type: 'link', attrs: { href: String(mark.attrs!.href) } }] : []
        return [{ type: mark.type, attrs: pick(names, mark.attrs) }]
      })
      return { type, text: node.text ?? '', ...(marks.length ? { marks } : {}) }
    }
    if (type === 'mention') {
      if (attrs?.kind === 'date') return isIsoDate(attrs.target) ? { type, attrs: { kind: 'date', target: attrs.target } } : null
      if (attrs?.kind === 'user') return { type, attrs: { kind: 'user', label: String(attrs.label ?? '') } }
      return { type, attrs: { kind: 'page', page: resolve.page(String(attrs?.target)) } }
    }
    const id = typeof attrs?.id === 'string' ? { id: attrs.id } : {}
    if (type === 'pageLink') return attrs?.pageId ? { type, attrs: { ...id, page: resolve.page(String(attrs.pageId)) } } : null
    if (type === 'database') return attrs?.databaseId ? { type, attrs: { ...id, database: resolve.database(String(attrs.databaseId)) } } : null
    const names = ATTRS[type]
    if (!names) return null
    const kept = { ...id, ...pick(names, attrs) } as Record<string, unknown>
    if (type === 'image' && kept.width !== undefined) kept.width = parseImageWidth(kept.width) ?? undefined
    const content = (node.content ?? []).map(convert).filter(child => child !== null)
    return { type, attrs: kept, ...(content.length ? { content } : {}) }
  }
  return convert(doc) ?? { type: 'doc' }
}

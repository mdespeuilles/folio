import { mergeAttributes, Node } from '@tiptap/core'
import { lineStart } from './line-start.ts'
import { asText, asUuid, dataAttribute, isUuid, linkBlockTokenizer, linkToken, renderLinkBlock } from './link-block.ts'

export const PAGE_SCHEME = 'folio-page:'
export const DATABASE_SCHEME = 'folio-database:'
export const USER_SCHEME = 'folio-user:'
export const DATE_SCHEME = 'folio-date:'

const pageIdOf = (href: string) => asUuid(href.startsWith(PAGE_SCHEME) ? href.slice(PAGE_SCHEME.length) : null)

/** Link to a page, or to a sub-page. `label` is the title when it was inserted: views show the current one. */
export const PageLink = Node.create({
  name: 'pageLink',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    pageId: dataAttribute('pageId', 'data-page-id', asUuid),
    label: dataAttribute('label', 'data-label', asText),
  }),
  parseHTML: () => [{ tag: 'div[data-type="pageLink"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'pageLink' }, HTMLAttributes)],
  renderText: ({ node }) => node.attrs.label ?? '',
  markdownTokenName: 'pageLink',
  markdownTokenizer: linkBlockTokenizer('pageLink', 'page'),
  parseMarkdown: (token, h) => {
    const { text, href } = linkToken(token)
    return h.createNode('pageLink', { pageId: pageIdOf(href), label: text || null })
  },
  renderMarkdown: ({ attrs }) => renderLinkBlock('page', { text: attrs?.label ?? '', href: attrs?.pageId ? PAGE_SCHEME + attrs.pageId : '' }),
})

const databaseIdOf = (href: string) => asUuid(href.startsWith(DATABASE_SCHEME) ? href.slice(DATABASE_SCHEME.length) : null)

/** A database shown in a page. The rows are not in the document: it only refers to `databases.id`. */
export const DatabaseBlock = Node.create({
  name: 'database',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    databaseId: dataAttribute('databaseId', 'data-database-id', asUuid),
    label: dataAttribute('label', 'data-label', asText),
  }),
  parseHTML: () => [{ tag: 'div[data-type="database"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'database' }, HTMLAttributes)],
  renderText: ({ node }) => node.attrs.label ?? '',
  markdownTokenName: 'database',
  markdownTokenizer: linkBlockTokenizer('database', 'database'),
  parseMarkdown: (token, h) => {
    const { text, href } = linkToken(token)
    return h.createNode('database', { databaseId: databaseIdOf(href), label: text || null })
  },
  renderMarkdown: ({ attrs }) => renderLinkBlock('database', { text: attrs?.label ?? '', href: attrs?.databaseId ? DATABASE_SCHEME + attrs.databaseId : '' }),
})

/** Live outline of the page, built from its headings. */
export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  parseHTML: () => [{ tag: 'div[data-type="tableOfContents"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'tableOfContents' }, HTMLAttributes)],
  markdownTokenName: 'tableOfContents',
  markdownTokenizer: {
    name: 'tableOfContents',
    level: 'block',
    start: lineStart(/\[TOC\]/i),
    tokenize(src) {
      const match = /^\[TOC\][^\S\n]*(?:\n|$)/i.exec(src)
      return match ? { type: 'tableOfContents', raw: match[0] } : undefined
    },
  },
  parseMarkdown: (_token, h) => h.createNode('tableOfContents', {}),
  renderMarkdown: () => '[TOC]',
})

export const MENTION_KINDS = ['user', 'page', 'date'] as const
export type MentionKind = (typeof MENTION_KINDS)[number]
const SCHEMES: Record<MentionKind, string> = { user: USER_SCHEME, page: PAGE_SCHEME, date: DATE_SCHEME }

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}
export const isMentionTarget = (kind: unknown, target: unknown) => (kind === 'date' ? isIsoDate(target) : (kind === 'user' || kind === 'page') && isUuid(target))

/** Inline mention of a person, a page or a date. `target` is an id, or an ISO date. */
export const Mention = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    kind: { ...dataAttribute('kind', 'data-mention', value => (MENTION_KINDS.includes(value as MentionKind) ? value as MentionKind : null)), default: 'page' },
    target: dataAttribute('target', 'data-target', asText),
    label: dataAttribute('label', 'data-label', asText),
  }),
  parseHTML: () => [{ tag: 'span[data-mention]', getAttrs: el => (isMentionTarget((el as HTMLElement).dataset.mention, (el as HTMLElement).dataset.target) ? null : false) }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', HTMLAttributes, node.attrs.label ?? ''],
  renderText: ({ node }) => `${node.attrs.kind === 'user' ? '@' : ''}${node.attrs.label ?? ''}`,
  markdownTokenName: 'mention',
  markdownTokenizer: {
    name: 'mention',
    level: 'inline',
    start: src => src.search(/\[[^\]\n]*\]\(folio-(?:user|page|date):/),
    tokenize(src) {
      const match = /^\[((?:\\.|[^\]\\\n])*)\]\(folio-(user|page|date):([\w-]+)\)/.exec(src)
      if (!match || !isMentionTarget(match[2], match[3])) return undefined
      return { type: 'mention', raw: match[0], kind: match[2], target: match[3], label: match[1]!.replace(/\\(.)/g, '$1').replace(/^@/, '') }
    },
  },
  parseMarkdown: (token, h) => h.createNode('mention', { kind: token.kind, target: token.target, label: token.label || null }),
  renderMarkdown: ({ attrs }) => {
    const kind = attrs?.kind as MentionKind
    const label = `${kind === 'user' ? '@' : ''}${String(attrs?.label ?? '').replace(/[[\]\\]/g, '\\$&')}`
    return `[${label}](${SCHEMES[kind]}${attrs?.target ?? ''})`
  },
})

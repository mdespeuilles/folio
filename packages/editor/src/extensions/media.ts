import { mergeAttributes, Node } from '@tiptap/core'
import { parseHttpUrl } from '../embed.ts'
import { FILE_SCHEME } from './image.ts'
import { asText, asUuid, dataAttribute, linkBlockTokenizer, linkToken, renderLinkBlock } from './link-block.ts'

const asUrl = (value: string | null) => (parseHttpUrl(value) ? value : null)
const asSize = (value: string | null) => (value && /^\d{1,12}$/.test(value) ? Number(value) : null)
const fileIdOf = (href: string) => asUuid(href.startsWith(FILE_SCHEME) ? href.slice(FILE_SCHEME.length) : null)

/** Attachment. Name, size and type are copied here so that the document reads well outside of the app. */
export const FileBlock = Node.create({
  name: 'file',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    fileId: dataAttribute('fileId', 'data-file-id', asUuid),
    name: dataAttribute('name', 'data-name', asText),
    size: dataAttribute('size', 'data-size', asSize),
    mime: dataAttribute('mime', 'data-mime', asText),
  }),
  parseHTML: () => [{ tag: 'div[data-type="file"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'file' }, HTMLAttributes)],
  renderText: ({ node }) => node.attrs.name ?? '',
  markdownTokenName: 'file',
  markdownTokenizer: linkBlockTokenizer('file', 'file'),
  parseMarkdown: (token, h) => {
    const { text, href, data } = linkToken(token)
    return h.createNode('file', { fileId: fileIdOf(href), name: text || null, size: asSize(data.size ?? null), mime: data.mime ?? null })
  },
  renderMarkdown: ({ attrs }) => renderLinkBlock('file', {
    text: attrs?.name ?? '', href: attrs?.fileId ? FILE_SCHEME + attrs.fileId : '', data: { size: attrs?.size, mime: attrs?.mime },
  }),
})

/** Web bookmark: the preview is stored with the page, nothing is fetched again to read it. */
export const Bookmark = Node.create({
  name: 'bookmark',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    url: dataAttribute('url', 'data-url', asUrl),
    title: dataAttribute('title', 'data-title', asText),
    description: dataAttribute('description', 'data-description', asText),
  }),
  parseHTML: () => [{ tag: 'div[data-type="bookmark"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'bookmark' }, HTMLAttributes)],
  renderText: ({ node }) => [node.attrs.title, node.attrs.url].filter(Boolean).join(' '),
  markdownTokenName: 'bookmark',
  markdownTokenizer: linkBlockTokenizer('bookmark', 'bookmark'),
  parseMarkdown: (token, h) => {
    const { text, href, detail } = linkToken(token)
    return h.createNode('bookmark', { url: asUrl(href), title: text && text !== href ? text : null, description: detail || null })
  },
  renderMarkdown: ({ attrs }) => renderLinkBlock('bookmark', { text: attrs?.title || attrs?.url || '', href: attrs?.url ?? '', detail: attrs?.description }),
})

/** Video or embedded page: an uploaded file, or an address played by a known provider (see embed.ts). */
export const Embed = Node.create({
  name: 'embed',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    url: dataAttribute('url', 'data-url', asUrl),
    fileId: dataAttribute('fileId', 'data-file-id', asUuid),
    name: dataAttribute('name', 'data-name', asText),
  }),
  parseHTML: () => [
    { tag: 'div[data-type="embed"]' },
    { tag: 'iframe[src]', getAttrs: el => ({ url: asUrl((el as HTMLElement).getAttribute('src')) }) },
  ],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-type': 'embed' }, HTMLAttributes)],
  renderText: ({ node }) => node.attrs.url ?? node.attrs.name ?? '',
  markdownTokenName: 'embed',
  markdownTokenizer: linkBlockTokenizer('embed', 'embed'),
  parseMarkdown: (token, h) => {
    const { text, href } = linkToken(token)
    const fileId = fileIdOf(href)
    return h.createNode('embed', fileId ? { fileId, name: text || null } : { url: asUrl(href) })
  },
  renderMarkdown: ({ attrs }) => renderLinkBlock('embed', {
    text: attrs?.name || attrs?.url || '', href: attrs?.fileId ? FILE_SCHEME + attrs.fileId : attrs?.url ?? '',
  }),
})

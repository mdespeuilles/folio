import { NuxtLink, PageTile, PublicDatabase, UIcon } from '#components'
import type { JSONContent } from '@tiptap/core'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { defineComponent, h, type PropType, type VNode, type VNodeArrayChildren } from 'vue'
import { useI18n } from '#imports'
import { parseCrop } from '../crop.ts'
import { embedTarget, isVideoUrl, parseHttpUrl } from '../embed.ts'
import { lowlight } from '../extensions/code.ts'
import { stripMathDelimiters } from '../extensions/equation.ts'
import type { PublicPageRef } from '../public.ts'

type Attrs = Record<string, unknown>
interface Hast { type: string, value?: string, properties?: { className?: string[] }, children?: Hast[] }

const CALLOUT_ICONS: Record<string, string> = { info: 'info', warning: 'triangle-alert', tip: 'lightbulb', danger: 'octagon-alert' }
const MARK_TAGS: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' }

const highlight = (nodes: Hast[]): VNodeArrayChildren => nodes.map(node => (node.type === 'text' ? node.value ?? '' : h('span', { class: node.properties?.className }, highlight(node.children ?? []))))
const plainText = (node: JSONContent): string => node.text ?? (node.content ?? []).map(plainText).join('')

/** Read-only document, rendered on the server: no editor is loaded. It only receives what `publicDocument` lets out. */
export default defineComponent({
  name: 'PublicDocument',
  props: {
    content: { type: Object as PropType<JSONContent>, required: true },
    fileUrl: { type: Function as PropType<(id: string, download?: boolean) => string>, required: true },
    pageUrl: { type: Function as PropType<(id: string) => string>, required: true },
  },
  setup(props) {
    const { t, n, locale } = useI18n()
    const date = (iso: string) => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
    const external = { target: '_blank', rel: 'noopener noreferrer nofollow' }

    const text = (node: JSONContent): VNode | string => (node.marks ?? []).reduce<VNode | string>((inner, { type, attrs }) => {
      if (type === 'link') return h('a', { href: attrs?.href, ...external }, [inner])
      if (type === 'textColor') return h('span', { 'data-text-color': attrs?.color }, [inner])
      if (type === 'highlight') return h('mark', { 'data-highlight': attrs?.color ?? 'yellow' }, [inner])
      return h(MARK_TAGS[type] ?? 'span', [inner])
    }, node.text ?? '')
    const children = (node: JSONContent): VNodeArrayChildren => (node.content ?? []).map(render)
    /** An empty paragraph keeps its height, as in the editor. */
    const inline = (node: JSONContent): VNodeArrayChildren => (node.content?.length ? children(node) : [h('br')])
    const common = (attrs: Attrs = {}) => ({ 'id': attrs.id as string | undefined, 'data-block-color': attrs.blockColor, 'data-block-background': attrs.blockBackground })

    const image = (node: JSONContent, attrs: Attrs) => {
      if (!attrs.fileId) return null
      const caption = plainText(node)
      const crop = parseCrop(attrs.crop)
      return h('figure', { class: 'folio-image', id: attrs.id }, [
        h('div', {
          class: ['folio-image-frame', { 'is-sized': attrs.width, 'is-cropped': crop }],
          style: { width: attrs.width ? `${attrs.width}px` : undefined, aspectRatio: crop ? String(crop.ratio) : undefined },
        }, [h('img', {
          src: props.fileUrl(attrs.fileId as string), alt: caption || t('editor.image.alt'), loading: 'lazy',
          style: crop
            ? { position: 'absolute', maxWidth: 'none', maxHeight: 'none', borderRadius: '0', width: `${100 / crop.width}%`, height: `${100 / crop.height}%`, left: `${-100 * crop.x / crop.width}%`, top: `${-100 * crop.y / crop.height}%` }
            : undefined,
        })]),
        caption ? h('figcaption', children(node)) : null,
      ])
    }
    const file = (attrs: Attrs) => {
      if (!attrs.fileId) return null
      const size = Number(attrs.size ?? 0)
      const index = size < 1000 ? 0 : size < 1e6 ? 1 : 2
      const label = size ? n(size / 1000 ** index, { style: 'unit', unit: (['byte', 'kilobyte', 'megabyte'] as const)[index], unitDisplay: 'short', maximumFractionDigits: index === 2 ? 1 : 0 }) : ''
      return h('a', { class: 'my-1.5 flex items-center gap-3 rounded-[10px] border border-default p-3 text-[15px] text-default! no-underline! hover:bg-muted', href: props.fileUrl(attrs.fileId as string, true), download: attrs.name ?? '' }, [
        h(UIcon, { name: 'i-lucide-file', class: 'size-6 shrink-0 text-(--text-blue)' }),
        h('span', { class: 'flex min-w-0 flex-1 flex-col leading-snug' }, [h('span', { class: 'truncate font-medium' }, String(attrs.name ?? t('editor.file.unnamed'))), h('span', { class: 'text-[12.5px] text-muted' }, label)]),
        h(UIcon, { name: 'i-lucide-download', class: 'size-[18px]' }),
      ])
    }
    const bookmark = (attrs: Attrs) => {
      const url = parseHttpUrl(attrs.url)
      if (!url) return null
      return h('a', { class: 'my-1.5 flex flex-col gap-1 rounded-[10px] border border-default px-3.5 py-3 text-[15px] leading-snug text-default! no-underline! hover:bg-muted', href: url.href, ...external }, [
        h('span', { class: 'truncate font-semibold' }, String(attrs.title ?? url.href)),
        attrs.description ? h('span', { class: 'line-clamp-2 text-[13px] text-muted' }, String(attrs.description)) : null,
        h('span', { class: 'truncate text-[12.5px] text-primary' }, url.hostname.replace(/^www\./, '')),
      ])
    }
    const embed = (attrs: Attrs) => {
      const target = embedTarget(attrs.url)
      const video = attrs.fileId ? props.fileUrl(attrs.fileId as string) : isVideoUrl(attrs.url) ? String(attrs.url) : undefined
      if (target) {
        return h('iframe', {
          src: target.src, title: target.provider, loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin', allowfullscreen: true, sandbox: 'allow-scripts allow-same-origin allow-presentation allow-popups allow-forms',
          allow: 'fullscreen; encrypted-media; picture-in-picture', class: 'my-1.5 block max-h-[640px] w-full rounded-[10px] border-0 bg-ink-900', style: { aspectRatio: String(target.ratio) },
        })
      }
      if (video) return h('video', { 'src': video, 'controls': true, 'preload': 'metadata', 'class': 'my-1.5 block max-h-[640px] w-full rounded-[10px] bg-ink-900', 'aria-label': String(attrs.name ?? t('editor.embed.video')) })
      const url = parseHttpUrl(attrs.url)
      return url ? h('p', [h('a', { href: url.href, ...external }, url.href)]) : null
    }
    const pageRef = (page: PublicPageRef | null) => (page
      ? h(NuxtLink, { to: props.pageUrl(page.id), class: 'flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1.5 font-medium text-default! no-underline! hover:bg-elevated' }, () => [h(PageTile, { icon: page.icon, color: page.color }), h('span', { class: 'min-w-0 truncate' }, page.title || t('page.untitled'))])
      : h('div', { class: 'flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1.5 text-muted' }, [h(UIcon, { name: 'i-lucide-lock', class: 'size-4' }), t('public.privatePage')]))
    const mention = (attrs: Attrs) => {
      const page = attrs.page as PublicPageRef | null | undefined
      const label = attrs.kind === 'date' ? date(String(attrs.target)) : attrs.kind === 'user' ? `@${attrs.label}` : page ? page.title || t('page.untitled') : t('public.privatePage')
      return h('span', { 'class': 'folio-mention', 'data-mention': attrs.kind, 'data-missing': attrs.kind === 'page' && !page ? '' : undefined }, [
        page ? h(NuxtLink, { to: props.pageUrl(page.id), class: 'text-inherit! no-underline!' }, () => label) : label,
      ])
    }
    const contents = () => {
      const headings: { id: string, level: number, text: string }[] = []
      const walk = (node: JSONContent) => {
        if (node.type === 'heading' && node.attrs?.id) {
          const label = plainText(node).trim()
          if (label) headings.push({ id: node.attrs.id, level: node.attrs.level ?? 1, text: label })
        }
        node.content?.forEach(walk)
      }
      walk(props.content)
      const first = Math.min(3, ...headings.map(heading => heading.level))
      return h('nav', { 'aria-label': t('editor.blocks.tableOfContents.label'), 'class': 'flex flex-col gap-1 py-1 text-[14px]' },
        headings.map(heading => h('a', { href: `#${heading.id}`, class: 'truncate no-underline! hover:underline!', style: { paddingLeft: `${(heading.level - first) * 16}px` } }, heading.text)))
    }
    const table = (node: JSONContent) => {
      const widths = (node.content?.[0]?.content ?? []).flatMap(cell => (cell.attrs?.colwidth as number[] | undefined) ?? Array.from({ length: Number(cell.attrs?.colspan ?? 1) }, () => 0))
      return h('div', { class: 'tableWrapper' }, [h('table', [
        h('colgroup', widths.map(width => h('col', { style: width ? { width: `${width}px` } : undefined }))),
        h('tbody', (node.content ?? []).map(row => h('tr', (row.content ?? []).map(cell => h(cell.type === 'tableHeader' ? 'th' : 'td', {
          colspan: cell.attrs?.colspan, rowspan: cell.attrs?.rowspan, style: cell.attrs?.align ? { textAlign: cell.attrs.align } : undefined,
        }, children(cell)))))),
      ])])
    }

    function render(node: JSONContent): VNode | string | null {
      const attrs = (node.attrs ?? {}) as Attrs
      switch (node.type) {
        case 'text': return text(node)
        case 'hardBreak': return h('br')
        case 'paragraph': return h('p', common(attrs), inline(node))
        case 'heading': return h(`h${attrs.level ?? 1}`, common(attrs), inline(node))
        case 'blockquote': return h('blockquote', common(attrs), [h('div', children(node)), attrs.source ? h('cite', { class: 'folio-quote-source not-italic' }, String(attrs.source)) : null])
        case 'bulletList': return h('ul', common(attrs), children(node))
        case 'orderedList': return h('ol', { ...common(attrs), start: attrs.start }, children(node))
        case 'listItem': return h('li', common(attrs), children(node))
        case 'taskList': return h('ul', { ...common(attrs), 'data-type': 'taskList' }, children(node))
        case 'taskItem': return h('li', { ...common(attrs), 'data-checked': String(attrs.checked === true) }, [h('label', [h('input', { 'type': 'checkbox', 'checked': attrs.checked === true, 'disabled': true, 'aria-label': plainText(node) })]), h('div', children(node))])
        case 'details': return h('details', { ...common(attrs), class: 'folio-details' }, children(node))
        case 'detailsSummary': return h('summary', inline(node))
        case 'detailsContent': return h('div', { 'data-type': 'detailsContent' }, children(node))
        case 'callout': return h('div', { ...common(attrs), 'class': 'folio-callout', 'data-variant': attrs.variant ?? 'info', 'style': attrs.blockColor ? { '--tone': `var(--text-${attrs.blockColor})` } : undefined }, [
          h(UIcon, { name: `i-lucide-${attrs.icon ?? CALLOUT_ICONS[String(attrs.variant ?? 'info')]}`, class: 'mt-1 size-[18px] shrink-0', style: { color: 'var(--tone)' } }),
          h('div', { 'data-node-view-content': '' }, children(node)),
        ])
        case 'codeBlock': {
          const code = plainText(node)
          const language = attrs.language as string | undefined
          const tree = language && lowlight.registered(language) ? lowlight.highlight(language, code) : lowlight.highlightAuto(code)
          return h('div', { class: 'folio-code', id: attrs.id as string | undefined }, [h('pre', [h('code', highlight(tree.children as Hast[]))])])
        }
        // KaTeX output, escaped by the library; `trust: false` (default) keeps \href inert.
        case 'equation': return h('div', { class: 'overflow-x-auto py-2 text-center', innerHTML: katex.renderToString(stripMathDelimiters(String(attrs.latex ?? '')), { displayMode: true, throwOnError: false }) })
        case 'horizontalRule': return h('hr')
        case 'image': return image(node, attrs)
        // Cards sit inside the block, which reaches into the margins.
        case 'file': return h('div', [file(attrs)])
        case 'bookmark': return h('div', [bookmark(attrs)])
        case 'embed': return h('div', [embed(attrs)])
        case 'columns': return h('div', { 'data-type': 'columns' }, children(node))
        case 'column': return h('div', { 'data-type': 'column', 'style': attrs.width ? { flexGrow: Number(attrs.width) } : undefined }, children(node))
        case 'table': return table(node)
        case 'tableOfContents': return contents()
        case 'pageLink': return h('div', [pageRef(attrs.page as PublicPageRef | null)])
        case 'mention': return mention(attrs)
        case 'database': return h('div', [h(PublicDatabase, { database: attrs.database as InstanceType<typeof PublicDatabase>['$props']['database'], pageUrl: props.pageUrl, fileUrl: props.fileUrl })])
        default: return null
      }
    }
    return () => h('div', { class: 'folio-doc folio-public' }, children(props.content))
  },
})

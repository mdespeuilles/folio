import { lookup as dnsLookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'

export interface LinkPreview { url: string, title: string, description: string }

const blocked = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(address, prefix, 'ipv4')
// Transition and documentation ranges: they can carry an internal IPv4 address.
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) blocked.addSubnet(address, prefix, 'ipv6')
const publicV6 = new BlockList()
publicV6.addSubnet('2000::', 3, 'ipv6')

/** Internal addresses (the NAS, its services, the local network) must never be reachable through a bookmark. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return !blocked.check(address, 'ipv4')
  return family === 6 && publicV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
}

const MAX_BYTES = 512 * 1024
const TIMEOUT_MS = 6000
const FILE_TIMEOUT_MS = 45_000

interface Page { status: number, location?: string, type: string, disposition: string, body: Buffer, truncated: boolean }
interface Limits { maxBytes: number, timeout: number, accept: string }
/** What may be reached. Only tests change it. */
export interface Guard { address: (address: string) => boolean, url: (url: URL) => boolean }
const GUARD: Guard = { address: isPublicAddress, url: url => /^https?:$/.test(url.protocol) && !url.port && !url.username }
const PAGE: Limits = { maxBytes: MAX_BYTES, timeout: TIMEOUT_MS, accept: 'text/html,application/xhtml+xml' }

function get(url: URL, limits: Limits, guard: Guard): Promise<Page> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && !guard.address(host)) { reject(new Error('forbidden address')); return }
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)', 'accept': limits.accept, 'accept-encoding': 'identity' },
      agent: false,
      signal: AbortSignal.timeout(limits.timeout),
      // The checked address is the one connected to: a second DNS answer cannot swap it.
      lookup: (hostname, options, callback) => {
        dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
          if (error) { callback(error, '', 0); return }
          if (!addresses.length || !addresses.every(({ address }) => guard.address(address))) { callback(new Error('forbidden address'), '', 0); return }
          if (options.all) callback(null, addresses)
          else callback(null, addresses[0]!.address, addresses[0]!.family)
        })
      },
    }, (response) => {
      const chunks: Buffer[] = []
      let size = 0
      const done = (truncated: boolean) => {
        resolve({ status: response.statusCode ?? 0, location: response.headers.location, type: response.headers['content-type'] ?? '', disposition: response.headers['content-disposition'] ?? '', body: Buffer.concat(chunks), truncated })
        request.destroy()
      }
      response.on('data', (chunk: Buffer) => {
        chunks.push(chunk)
        size += chunk.length
        if (size > limits.maxBytes) done(true)
      })
      response.on('end', () => done(false))
      response.on('error', reject)
      // Cut short: what was received is not the file.
      response.on('aborted', () => reject(new Error('aborted')))
    })
    request.on('error', reject)
  })
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', laquo: '«', raquo: '»', hellip: '…', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' }
const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? all
  const code = dec ? Number(dec) : Number.parseInt(hex, 16)
  return code > 0 && code <= 0x10FFFF && !(code >= 0xD800 && code <= 0xDFFF) ? String.fromCodePoint(code) : ''
})
// eslint-disable-next-line no-control-regex
const clean = (text: string | undefined, max: number) => decode(text ?? '').replace(/[\u0000-\u001F\u007F\s]+/g, ' ').trim().slice(0, max)

export function readPreview(html: string): { title: string, description: string } {
  const head = html.slice(0, 200_000)
  const meta = new Map<string, string>()
  for (const [tag] of head.matchAll(/<meta\s[^>]{1,2000}>/gi)) {
    const attr = (name: string) => {
      const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag)
      return match?.[1] ?? match?.[2] ?? match?.[3]
    }
    const key = (attr('property') ?? attr('name'))?.toLowerCase()
    const content = attr('content')
    if (key && content && !meta.has(key)) meta.set(key, content)
  }
  const title = /<title[^>]*>([^<]{0,1000})/i.exec(head)?.[1]
  return {
    title: clean(meta.get('og:title') ?? meta.get('twitter:title') ?? title, 300),
    description: clean(meta.get('og:description') ?? meta.get('description') ?? meta.get('twitter:description'), 500),
  }
}

function text(page: Page): string {
  const charset = /charset=["']?([\w-]+)/i.exec(page.type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(page.body.subarray(0, 2048).toString('latin1'))?.[1] ?? 'utf-8'
  try { return new TextDecoder(charset).decode(page.body) }
  catch { return page.body.toString('utf8') }
}

/** Title and description of a public web page. Null when it cannot be read: the bookmark then only shows its address. */
export async function unfurl(address: URL): Promise<LinkPreview | null> {
  let url = address
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (!GUARD.url(url)) return null
      const page = await get(url, PAGE, GUARD)
      if (page.status >= 300 && page.status < 400 && page.location) { url = new URL(page.location, url); continue }
      if (page.status !== 200 || !/^(?:text\/html|application\/xhtml)/i.test(page.type)) return null
      return { url: address.href, ...readPreview(text(page)) }
    }
  }
  catch { /* unreachable, refused or too slow */ }
  return null
}

/** A file of a public web site. Null when it cannot be read, whatever the reason: nothing is learned about what is inside the network. */
export async function downloadPublic(address: URL, maxBytes: number, guard: Guard = GUARD): Promise<{ body: Buffer, mime: string, filename: string } | 'too_large' | null> {
  let url = address
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (!guard.url(url)) return null
      const page = await get(url, { maxBytes, timeout: FILE_TIMEOUT_MS, accept: '*/*' }, guard)
      if (page.status >= 300 && page.status < 400 && page.location) { url = new URL(page.location, url); continue }
      if (page.status !== 200) return null
      if (page.truncated) return 'too_large'
      const named = /filename\*=UTF-8''([^;]+)/i.exec(page.disposition)?.[1] ?? /filename="?([^";]+)/i.exec(page.disposition)?.[1] ?? url.pathname.split('/').pop() ?? ''
      let filename = named
      try { filename = decodeURIComponent(named) }
      catch { /* kept as it is */ }
      return { body: page.body, mime: page.type.split(';')[0]!.trim().toLowerCase(), filename }
    }
  }
  catch { /* unreachable, refused or too slow */ }
  return null
}

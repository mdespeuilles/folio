export interface EmbedTarget { provider: string, src: string, ratio: number }

const id = (value: string | null | undefined, pattern = /^[\w-]{1,64}$/) => (value && pattern.test(value) ? value : null)

export function parseHttpUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  try {
    const url = new URL(value.trim())
    // Chrome accepts spaces in a host name.
    if (!/^(?:[\w.-]+|\[[\da-f:.]+\])$/i.test(url.hostname)) return null
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url : null
  }
  catch { return null }
}

/** Only known players are framed: the frame address is rebuilt here, never taken from the document. */
export function embedTarget(value: unknown): EmbedTarget | null {
  const url = parseHttpUrl(value)
  if (!url) return null
  const host = url.hostname.replace(/^(?:www|m)\./, '')
  const path = url.pathname.split('/').filter(Boolean)
  const wide = 16 / 9
  const make = (provider: string, src: string | null, ratio = wide) => (src ? { provider, src, ratio } : null)

  if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host === 'youtu.be') {
    const video = id(host === 'youtu.be' ? path[0] : ['embed', 'shorts', 'live'].includes(path[0] ?? '') ? path[1] : url.searchParams.get('v'))
    const start = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(url.searchParams.get('t') ?? url.searchParams.get('start') ?? '')
    const seconds = start ? Number(start[1] ?? 0) * 3600 + Number(start[2] ?? 0) * 60 + Number(start[3] ?? 0) : 0
    return make('YouTube', video && `https://www.youtube-nocookie.com/embed/${video}${seconds ? `?start=${seconds}` : ''}`, path[0] === 'shorts' ? 9 / 16 : wide)
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const index = path.findIndex(part => /^\d+$/.test(part))
    const video = path[index]
    const hash = id(url.searchParams.get('h') ?? path[index + 1], /^[\da-f]{6,20}$/)
    return make('Vimeo', index >= 0 && video ? `https://player.vimeo.com/video/${video}?dnt=1${hash ? `&h=${hash}` : ''}` : null)
  }
  if (host === 'loom.com') {
    const video = id(['share', 'embed'].includes(path[0] ?? '') ? path[1] : null)
    return make('Loom', video && `https://www.loom.com/embed/${video}`)
  }
  if (host === 'figma.com' && ['file', 'design', 'proto', 'board', 'slides', 'deck'].includes(path[0] ?? '') && id(path[1])) {
    const target = new URL(`https://www.figma.com/${path[0]}/${path[1]}`)
    const node = id(url.searchParams.get('node-id'), /^[\w:%-]{1,64}$/)
    if (node) target.searchParams.set('node-id', node)
    return make('Figma', `https://www.figma.com/embed?embed_host=folio&url=${encodeURIComponent(target.href)}`)
  }
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const video = id(host === 'dai.ly' ? path[0] : path[0] === 'video' ? path[1] : null)
    return make('Dailymotion', video && `https://geo.dailymotion.com/player.html?video=${video}`)
  }
  if (host === 'open.spotify.com') {
    const [kind, item] = path.slice(path[0]?.startsWith('intl-') ? 1 : 0)
    const known = ['track', 'album', 'playlist', 'episode', 'show', 'artist'].includes(kind ?? '')
    return make('Spotify', known && id(item) ? `https://open.spotify.com/embed/${kind}/${item}` : null, 2.2)
  }
  if (host === 'codepen.io' && path[1] === 'pen' && id(path[0]) && id(path[2])) {
    return make('CodePen', `https://codepen.io/${path[0]}/embed/${path[2]}?default-tab=result`)
  }
  if (host === 'codesandbox.io' && ['s', 'embed'].includes(path[0] ?? '') && id(path[1])) {
    return make('CodeSandbox', `https://codesandbox.io/embed/${path[1]}`)
  }
  return null
}

/** A direct link to a video file is played by the browser itself. */
export const isVideoUrl = (value: unknown) => /\.(?:mp4|webm|ogv)$/i.test(parseHttpUrl(value)?.pathname ?? '')

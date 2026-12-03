/** About 250 tokens of French: well inside the 512 the model reads. */
export const CHUNK_SIZE = 1000
/** Beyond that, the rest of a very long page is left out of semantic search (full-text search still sees it). */
export const MAX_CHUNKS = 200

/** Cuts a piece longer than `size` at sentence ends, else at spaces, else anywhere. */
function split(text: string, size: number): string[] {
  const out: string[] = []
  let rest = text
  while (rest.length > size) {
    const window = rest.slice(0, size + 1)
    let cut = Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '))
    cut = cut > size / 2 ? cut + 1 : window.lastIndexOf(' ')
    if (cut <= size / 2) cut = size
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

/**
 * The passages of a page: whole lines (paragraphs, list items…) grouped up to `size` characters.
 * A page without text gives its title alone, so that it can still be found by meaning; a blank page gives nothing.
 */
export function chunkText(title: string, text: string, size = CHUNK_SIZE): string[] {
  const chunks: string[] = []
  let current = ''
  for (const line of text.split('\n').map(item => item.trim()).filter(Boolean)) {
    for (const piece of line.length > size ? split(line, size) : [line]) {
      if (current && current.length + 1 + piece.length > size) {
        chunks.push(current)
        current = ''
      }
      current = current ? `${current}\n${piece}` : piece
    }
    if (chunks.length >= MAX_CHUNKS) break
  }
  if (current) chunks.push(current)
  if (!chunks.length && title.trim()) chunks.push(title.trim())
  return chunks.slice(0, MAX_CHUNKS)
}

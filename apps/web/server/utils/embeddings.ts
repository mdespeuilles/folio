import type { SimilarPage, TeamScope } from '@folio/db'
import type { FeatureExtractionPipeline } from '@huggingface/transformers'

/** Computes embeddings on this server: no text leaves it. */
export interface Embedder {
  /** Stored with each passage: changing it recomputes them all. */
  model: string
  passages: (title: string, chunks: string[]) => Promise<number[][]>
  query: (text: string) => Promise<number[]>
}

export const EMBEDDING_DIMENSIONS = 384
const MODEL = 'multilingual-e5-small'
/** ONNX export of intfloat/multilingual-e5-small (MIT), pinned: docker/Dockerfile fetches the same files. */
export const MODEL_ID = 'Xenova/multilingual-e5-small'
export const MODEL_REVISION = '761b726dd34fb83930e26aab4e9ac3899aa1fa78'
const IDLE_MS = 10 * 60_000
const BATCH = 8

/** e5 is trained with these prefixes; the title gives each passage its context. */
const passageInput = (title: string, chunk: string) => `passage: ${title.trim() ? `${title.trim()}\n` : ''}${chunk}`
const queryInput = (text: string) => `query: ${text}`

function localEmbedder(): Embedder {
  let loading: Promise<FeatureExtractionPipeline> | undefined
  let busy = 0
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const load = () => loading ??= (async () => {
    const { env, pipeline } = await import('@huggingface/transformers')
    // In the Docker image, the model is copied at build time: nothing is downloaded on the NAS.
    const dir = process.env.EMBEDDINGS_MODELS_DIR?.trim()
    if (dir) {
      env.localModelPath = dir
      env.allowRemoteModels = false
    }
    // Two threads: indexing must leave the rest of the NAS breathing.
    return pipeline('feature-extraction', MODEL_ID, { revision: MODEL_REVISION, dtype: 'q8', session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } })
  })().catch((error) => {
    loading = undefined
    throw error
  })
  /** The model takes about 400 MB: unused for a while, it is let go, and reloaded (under a second) when needed. */
  const release = () => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(async () => {
      const current = loading
      if (busy || !current) return
      loading = undefined
      await (await current.catch(() => null))?.dispose()
    }, IDLE_MS)
    idleTimer.unref()
  }
  const embed = async (inputs: string[]): Promise<number[][]> => {
    busy++
    clearTimeout(idleTimer)
    try {
      const extractor = await load()
      const out: number[][] = []
      for (let i = 0; i < inputs.length; i += BATCH) {
        const tensor = await extractor(inputs.slice(i, i + BATCH), { pooling: 'mean', normalize: true })
        out.push(...(tensor.tolist() as number[][]))
        tensor.dispose()
      }
      return out
    }
    finally {
      if (!--busy) release()
    }
  }
  return {
    model: MODEL,
    passages: (title, chunks) => embed(chunks.map(chunk => passageInput(title, chunk))),
    query: async text => (await embed([queryInput(text)]))[0]!,
  }
}

/**
 * Tests only: words hashed into the vector, so that pages sharing words are close.
 * Deterministic and instant; says nothing about meaning.
 */
export function fakeEmbedder(): Embedder {
  const vector = (text: string): number[] => {
    const out: number[] = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0)
    const words = text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
    for (const word of words.filter(item => item.length > 2 && item !== 'passage' && item !== 'query')) {
      let hash = 2166136261
      for (const char of word.slice(0, 6)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
      out[(hash >>> 0) % EMBEDDING_DIMENSIONS]! += 1
    }
    const norm = Math.hypot(...out) || 1
    return out.map(value => value / norm)
  }
  return {
    model: 'fake',
    passages: async (title, chunks) => chunks.map(chunk => vector(passageInput(title, chunk))),
    query: async text => vector(queryInput(text)),
  }
}

let embedder: Embedder | null | undefined

/** SEMANTIC_SEARCH: empty for the local model, `off` to disable semantic search. */
export function useEmbedder(): Embedder | null {
  if (embedder !== undefined) return embedder
  const mode = process.env.SEMANTIC_SEARCH?.trim().toLowerCase()
  embedder = mode === 'off' ? null : mode === 'fake' ? fakeEmbedder() : localEmbedder()
  return embedder
}

/**
 * Pages close in meaning to the query, closest first. e5 similarities sit in a narrow band (about 0.75 to 0.9):
 * below the floor, nothing is related. With `nearBest`, only those almost as close as the best one are kept.
 */
export async function similarPages(scope: Pick<TeamScope, 'chunks'>, embedding: number[], model: string, options: { limit: number, nearBest: boolean }): Promise<SimilarPage[]> {
  const found = await scope.chunks.similar(embedding, model, options.limit)
  const { floor, margin } = model === 'fake' ? { floor: 0.3, margin: 0.5 } : { floor: 0.8, margin: 0.03 }
  const best = found[0]?.score ?? 0
  return found.filter(hit => hit.score >= floor && (!options.nearBest || hit.score >= best - margin))
}

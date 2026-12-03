import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { beforeAll, expect, it } from 'vitest'
import { MODEL_ID, useEmbedder } from '../server/utils/embeddings.ts'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const dir = `${root}.cache/models`

// The real model, once: fetched the first time (about 135 MB), then read from .cache/models.
beforeAll(() => {
  if (!existsSync(`${dir}/${MODEL_ID}/onnx/model_quantized.onnx`)) execFileSync(process.execPath, [`${root}scripts/fetch-embedding-model.ts`, dir], { stdio: 'inherit' })
  process.env.EMBEDDINGS_MODELS_DIR = dir
  delete process.env.SEMANTIC_SEARCH
}, 300_000)

it('puts pages about the same thing close together, across languages', async () => {
  const embedder = useEmbedder()!
  expect(embedder.model).toBe('multilingual-e5-small')
  const passages = ['Le radiateur du salon ne chauffe plus, il faut purger le circuit.', 'Recette de la tarte aux pommes : pâte brisée, pommes, sucre.', 'Réunion budget 2027 avec le comptable.']
  const vectors = await embedder.passages('', passages)
  expect(vectors.map(vector => vector.length)).toEqual([384, 384, 384])
  const closest = async (query: string) => {
    const q = await embedder.query(query)
    const scores = vectors.map(vector => vector.reduce((sum, value, i) => sum + value * q[i]!, 0))
    return passages[scores.indexOf(Math.max(...scores))]
  }
  expect(await closest('chauffage de la maison')).toBe(passages[0])
  expect(await closest('pâtisserie')).toBe(passages[1])
  expect(await closest('how to fix the heater')).toBe(passages[0])
}, 60_000)

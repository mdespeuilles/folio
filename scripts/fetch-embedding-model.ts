/**
 * Downloads the embedding model into a folder, laid out as EMBEDDINGS_MODELS_DIR expects.
 * Run when the Docker image is built, so that the NAS never downloads anything: node scripts/fetch-embedding-model.ts <folder>
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { MODEL_ID, MODEL_REVISION } from '../apps/web/server/utils/embeddings.ts'

const FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx']
const target = process.argv[2]
if (!target) throw new Error('Usage: node scripts/fetch-embedding-model.ts <folder>')

for (const file of FILES) {
  const response = await fetch(`https://huggingface.co/${MODEL_ID}/resolve/${MODEL_REVISION}/${file}`)
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`)
  const path = join(target, MODEL_ID, file)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, Buffer.from(await response.arrayBuffer()))
  console.log(`[model] ${file}`)
}

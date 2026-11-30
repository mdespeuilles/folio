import { createStorage, storageConfigFromEnv } from './index.ts'

const config = storageConfigFromEnv()
const created = await createStorage(config).ensureBucket()
console.log(`[storage] bucket "${config.bucket}" ${created ? 'created' : 'already exists'}`)

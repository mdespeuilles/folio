import type { Readable } from 'node:stream'
import { finished } from 'node:stream/promises'
import {
  CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export interface StorageConfig {
  endpoint: string
  /** Address reachable by the browser, when it differs from `endpoint` (containers). */
  publicEndpoint?: string
  region: string
  bucket: string
  accessKey: string
  secretKey: string
  forcePathStyle: boolean
}

export function storageConfigFromEnv(env: Record<string, string | undefined> = process.env): StorageConfig {
  const required = (key: string) => {
    const value = env[key]
    if (!value) throw new Error(`${key} is required`)
    return value
  }
  return {
    endpoint: required('S3_ENDPOINT'),
    publicEndpoint: env.S3_PUBLIC_ENDPOINT || undefined,
    region: env.S3_REGION || 'us-east-1',
    bucket: required('S3_BUCKET'),
    accessKey: required('S3_ACCESS_KEY'),
    secretKey: required('S3_SECRET_KEY'),
    forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false',
  }
}

export const teamPrefix = (teamId: string) => `teams/${teamId}/`
export const fileKey = (teamId: string, fileId: string) => `${teamPrefix(teamId)}files/${fileId}`

function assertTeamKey(teamId: string, key: string) {
  if (!key.startsWith(teamPrefix(teamId))) throw new Error('storage key outside of the team prefix')
}

export function createStorage(config: StorageConfig) {
  const client = (endpoint: string) => new S3Client({
    endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
    // Keeps presigned PUTs usable from a browser, and compatible with non-AWS servers.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  const internal = client(config.endpoint)
  const external = config.publicEndpoint ? client(config.publicEndpoint) : internal
  const { bucket: Bucket } = config

  return {
    /** Direct browser upload. Type and size are part of the signature. */
    signUpload(teamId: string, key: string, options: { mime: string, size: number, expiresIn?: number }) {
      assertTeamKey(teamId, key)
      return getSignedUrl(external, new PutObjectCommand({ Bucket, Key: key, ContentType: options.mime, ContentLength: options.size }), {
        expiresIn: options.expiresIn ?? 300,
        signableHeaders: new Set(['content-type', 'content-length', 'host']),
      })
    },
    signDownload(teamId: string, key: string, options: { mime: string, filename: string, inline: boolean, expiresIn?: number }) {
      assertTeamKey(teamId, key)
      const disposition = `${options.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(options.filename)}`
      return getSignedUrl(external, new GetObjectCommand({
        Bucket, Key: key, ResponseContentType: options.mime, ResponseContentDisposition: disposition,
      }), { expiresIn: options.expiresIn ?? 300 })
    },
    /** For what does not come from a browser (MCP). */
    async put(teamId: string, key: string, body: Uint8Array, mime: string) {
      assertTeamKey(teamId, key)
      await internal.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: mime, ContentLength: body.length }))
    },
    async putStream(teamId: string, key: string, body: Readable, mime: string, size: number) {
      assertTeamKey(teamId, key)
      const failed = new AbortController()
      const abort = () => failed.abort()
      // The HTTP client otherwise keeps waiting when the stream stops before Content-Length.
      body.once('error', abort)
      const completion = finished(body, { cleanup: true })
      try {
        const upload = internal.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: mime, ContentLength: size }), {
          abortSignal: AbortSignal.any([failed.signal, AbortSignal.timeout(300_000)]),
        })
        await Promise.all([upload, completion])
      }
      finally {
        body.destroy()
        await completion.catch(() => undefined)
        body.off('error', abort)
      }
    },
    async read(teamId: string, key: string): Promise<Buffer> {
      assertTeamKey(teamId, key)
      const object = await internal.send(new GetObjectCommand({ Bucket, Key: key }))
      return Buffer.from(await object.Body!.transformToByteArray())
    },
    async stat(teamId: string, key: string): Promise<{ size: number, mime?: string } | null> {
      assertTeamKey(teamId, key)
      try {
        const head = await internal.send(new HeadObjectCommand({ Bucket, Key: key }))
        return { size: head.ContentLength ?? 0, mime: head.ContentType }
      }
      catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null
        throw error
      }
    },
    async remove(teamId: string, keys: string[]) {
      keys.forEach(key => assertTeamKey(teamId, key))
      for (let i = 0; i < keys.length; i += 1000) {
        await internal.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys.slice(i, i + 1000).map(Key => ({ Key })), Quiet: true } }))
      }
    },
    async ensureBucket() {
      try {
        await internal.send(new HeadBucketCommand({ Bucket }))
        return false
      }
      catch (error) {
        if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 404) throw error
        await internal.send(new CreateBucketCommand({ Bucket }))
        return true
      }
    },
  }
}
export type Storage = ReturnType<typeof createStorage>

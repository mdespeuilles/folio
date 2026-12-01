import { ConflictError, InvalidError, NotFoundError } from '@folio/db'
import type { H3Event } from 'h3'
import type { z } from 'zod'

/** Errors carry a code; the interface translates it (`errors.<code>`). */
export const apiError = (statusCode: number, code: string) => createError({ statusCode, statusMessage: code, data: { code } })
export const notFound = () => apiError(404, 'not_found')

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export function uuidParam(event: H3Event, name = 'id'): string {
  const value = getRouterParam(event, name) ?? ''
  if (!uuidPattern.test(value)) throw notFound()
  return value
}

export async function body<T extends z.ZodType>(event: H3Event, schema: T): Promise<z.infer<T>> {
  const result = schema.safeParse(await readBody(event).catch(() => undefined))
  if (!result.success) throw apiError(422, 'invalid_input')
  return result.data
}

export async function translateErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  }
  catch (error) {
    if (error instanceof NotFoundError) throw notFound()
    if (error instanceof InvalidError) throw apiError(422, 'invalid_input')
    if (error instanceof ConflictError) throw apiError(409, error.message)
    throw error
  }
}

/** Public address of the app. From the environment when known: the address of the request is what the client says. */
export function appOrigin(event: H3Event): string {
  return process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin
}

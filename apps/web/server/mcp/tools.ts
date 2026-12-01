import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { ConflictError, InvalidError, NotFoundError } from '@folio/db'
import { EditError } from '@folio/editor'
import { ToolError } from './context.ts'

export const MAX_MARKDOWN = 500_000

const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text }] })

/** A page of another team, a trashed page and an unknown id get the same answer. */
function explain(error: unknown): string {
  if (error instanceof ToolError || error instanceof EditError) return error.message
  if (error instanceof NotFoundError || (error as { statusCode?: number }).statusCode === 404) return 'Not found.'
  if (error instanceof InvalidError) return 'Some values are not valid.'
  if (error instanceof ConflictError) return `Refused: ${error.message}.`
  if ((error as { statusCode?: number }).statusCode === 503) return 'The collaboration server cannot be reached. Nothing was changed: try again in a moment.'
  if ((error as { statusCode?: number }).statusCode === 429) return 'Too many requests: try again in a minute.'
  console.error('[mcp] tool failed', error)
  return 'Unexpected error. Nothing more is known.'
}

/** An answer with more than JSON: an image, the text of a file. */
export class Answer {
  data: unknown
  extra: CallToolResult['content']
  constructor(data: unknown, extra: CallToolResult['content']) { this.data = data; this.extra = extra }
}

/** A tool answers with JSON, or with an error the program can read. */
export const answer = <Input>(run: (input: Input) => Promise<unknown>) => async (input: Input): Promise<CallToolResult> => {
  try {
    const result = await run(input)
    const { data, extra } = result instanceof Answer ? result : new Answer(result, [])
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }, ...extra] }
  }
  catch (error) { return failure(explain(error)) }
}

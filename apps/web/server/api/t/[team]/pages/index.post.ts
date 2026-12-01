import { contentFromJson, importedContent } from '@folio/editor'
import { z } from 'zod'

const schema = z.object({
  parentId: z.uuid().nullish(),
  title: z.string().max(300).transform(title => title.replaceAll('\u0000', '')).optional(),
  icon: z.enum(PAGE_ICON_NAMES).optional(),
  color: z.enum(PAGE_COLOR_NAMES).optional(),
  /** ProseMirror document of an imported page. */
  content: z.looseObject({ type: z.literal('doc') }).optional(),
})

export default defineTeamHandler(async (event, { userId, withTeam }) => {
  const { content, ...input } = await body(event, schema)
  let derived
  try { derived = contentFromJson(content && importedContent(content)) }
  catch { throw apiError(422, 'invalid_input') }
  // The first paragraph is created here once, so two tabs never each insert their own.
  return withTeam(({ pages }) => pages.create({ ...input, ...derived, createdBy: userId }))
})

import { inject, type InjectionKey, reactive } from 'vue'

export interface ContextPage { id: string, parentId: string | null, title: string, icon: string, color: string }

export interface ContextDatabase { id: string, pageId: string, title: string, icon: string, color: string }

/** What node views need from the host app. */
export interface EditorContext {
  fileUrl: (fileId: string, download?: boolean) => string
  /** Uploads to S3, then sets the file on the block with this id, wherever it has moved meanwhile. Errors are reported to the user. */
  uploadFile: (blockId: string, file: File) => Promise<boolean>
  acceptedImages: string
  acceptedVideos: string
  /** Blocks being uploaded, by block id. */
  uploads: Map<string, File>
  /** Progress of each upload, from 0 to 1. */
  progress: Map<string, number>
  team: string
  currentPageId: string
  databases: () => Promise<ContextDatabase[]>
  /** Blocks whose database is being created, by block id. */
  creating: Set<string>
  page: (id: string) => ContextPage | undefined
  searchPages: (query: string) => ContextPage[]
  pageHref: (id: string) => string
  openPage: (id: string) => void
  memberName: (id: string) => string | undefined
  /** Title and description of a web page, null when unreadable. */
  unfurl: (url: string) => Promise<{ title: string, description: string } | null>
}
export const EDITOR_CONTEXT: InjectionKey<EditorContext> = Symbol('folio-editor')
export const createUploads = () => reactive(new Map<string, File>()) as Map<string, File>

export function useEditorContext(): EditorContext {
  const context = inject(EDITOR_CONTEXT)
  if (!context) throw new Error('EDITOR_CONTEXT is not provided')
  return context
}

import { inject, type InjectionKey, reactive } from 'vue'

/** What node views need from the host app. */
export interface EditorContext {
  fileUrl: (fileId: string) => string
  /** Uploads to S3, then sets the file on the block with this id, wherever it has moved meanwhile. Errors are reported to the user. */
  uploadImage: (blockId: string, file: File) => Promise<boolean>
  acceptedImages: string
  /** Blocks being uploaded, by block id. */
  uploads: Map<string, File>
}
export const EDITOR_CONTEXT: InjectionKey<EditorContext> = Symbol('folio-editor')
export const createUploads = () => reactive(new Map<string, File>()) as Map<string, File>

export function useEditorContext(): EditorContext {
  const context = inject(EDITOR_CONTEXT)
  if (!context) throw new Error('EDITOR_CONTEXT is not provided')
  return context
}

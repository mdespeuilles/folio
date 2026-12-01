import { readMarkdownFile } from '@folio/editor'

const MAX_IMPORT_SIZE = 5 * 1024 * 1024

/** Pages that have just been imported: their external images are copied when they are first opened. */
export const useImportedPages = () => useState<string[]>('imported-pages', () => [])

export function usePageImport() {
  const { t } = useI18n()
  const toast = useToast()
  const { slug, create, refresh } = usePages()
  const { message } = useApiError()
  const imported = useImportedPages()
  const importing = ref(false)

  async function importFiles(files: File[]) {
    if (importing.value || !files.length) return
    importing.value = true
    const done: string[] = []
    const failed: string[] = []
    let reason = ''
    for (const file of files) {
      try {
        if (!/\.(?:md|markdown|txt)$/i.test(file.name) || file.size > MAX_IMPORT_SIZE) throw Object.assign(new Error('import'), { data: { data: { code: 'import_unsupported' } } })
        done.push((await create(readMarkdownFile(file.name, await file.text()))).id)
      }
      catch (e) {
        failed.push(file.name)
        reason = message(e)
      }
    }
    importing.value = false
    await refresh().catch(() => {})
    if (done.length) toast.add({ title: t('import.done', { n: done.length }, done.length), icon: 'i-lucide-check', color: 'success' })
    if (failed.length) toast.add({ title: t('import.failed', { files: failed.join(', ') }), description: reason, icon: 'i-lucide-circle-alert', color: 'error' })
    imported.value = [...imported.value, ...done]
    if (done[0]) await navigateTo(`/t/${slug.value}/p/${done[0]}`)
  }
  return { importing, importFiles }
}

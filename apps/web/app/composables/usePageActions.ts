export function usePageActions() {
  const { t } = useI18n()
  const toast = useToast()
  const route = useRoute()
  const { slug, trash, restore, byId } = usePages()
  const { show } = useApiError()

  /** Moves a page to the trash, with an undo in the toast. */
  async function trashPage(id: string) {
    const parentId = byId.value.get(id)?.parentId
    try {
      const ids = await trash(id)
      if (ids.includes(String(route.params.page))) await navigateTo(parentId ? `/t/${slug.value}/p/${parentId}` : `/t/${slug.value}`)
      toast.add({
        title: t('trash.moved'),
        icon: 'i-lucide-trash-2',
        actions: [{ label: t('trash.undo'), color: 'neutral', variant: 'outline', onClick: () => {
          restore(id).then(() => navigateTo(`/t/${slug.value}/p/${id}`)).catch(show)
        } }],
      })
    }
    catch (e) { show(e) }
  }
  return { trashPage }
}

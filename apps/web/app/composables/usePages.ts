import type { JSONContent } from '@tiptap/core'

export interface PageNode extends PageItem { children: PageNode[] }

/** Page tree of the team in the URL. State is keyed by team, so teams never mix. */
export function usePages() {
  const route = useRoute()
  const slug = computed(() => String(route.params.team))
  const all = useState<Record<string, PageItem[]>>('pages', () => ({}))
  const request = useRequestFetch()
  const base = () => `/api/t/${slug.value}`

  const list = computed(() => all.value[slug.value] ?? [])
  const byId = computed(() => new Map(list.value.map(page => [page.id, page])))
  const tree = computed<PageNode[]>(() => {
    const nodes = new Map(list.value.map(page => [page.id, { ...page, children: [] as PageNode[] }]))
    const roots: PageNode[] = []
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined
      ;(parent?.children ?? roots).push(node)
    }
    return roots
  })
  const ancestors = (id: string): PageItem[] => {
    const path: PageItem[] = []
    for (let page = byId.value.get(id); page; page = page.parentId ? byId.value.get(page.parentId) : undefined) {
      if (path.includes(page)) break
      path.unshift(page)
    }
    return path
  }
  const isInside = (id: string, ancestorId: string) => ancestors(id).some(page => page.id === ancestorId)

  const refresh = async () => {
    const team = slug.value
    all.value[team] = await request<PageItem[]>(`/api/t/${team}/pages`)
  }
  /** Local change, shown at once; the server stays the source of truth. */
  const patchLocal = (id: string, patch: Partial<PageItem>) => {
    all.value[slug.value] = list.value.map(page => (page.id === id ? { ...page, ...patch } : page))
  }
  const create = async (input: { parentId?: string | null, title?: string, content?: JSONContent } = {}) => {
    const page = await $fetch<PageItem>(`${base()}/pages`, { method: 'POST', body: input })
    await refresh()
    return page
  }
  const update = async (id: string, patch: { title?: string, icon?: string, color?: string, fullWidth?: boolean, coverPosition?: number }, options: { keepalive?: boolean } = {}) => {
    patchLocal(id, patch)
    await $fetch(`${base()}/pages/${id}`, { method: 'PATCH', body: patch, keepalive: options.keepalive })
  }
  const setCover = async (id: string, fileId: string | null) => {
    const page = await $fetch<PageItem>(`${base()}/pages/${id}/cover`, { method: 'PUT', body: { fileId } })
    patchLocal(id, { coverFileId: page.coverFileId, coverPosition: page.coverPosition })
  }
  const move = async (id: string, parentId: string | null, index: number) => {
    await $fetch(`${base()}/pages/${id}/move`, { method: 'POST', body: { parentId, index } }).finally(refresh)
  }
  const trash = async (id: string) => {
    const { ids } = await $fetch<{ ids: string[] }>(`${base()}/pages/${id}`, { method: 'DELETE' })
    await refresh()
    return ids
  }
  const listTrash = () => $fetch<PageItem[]>(`${base()}/trash`)
  const restore = async (id: string) => {
    await $fetch(`${base()}/trash/${id}/restore`, { method: 'POST' })
    await refresh()
  }
  const purge = (id: string) => $fetch(`${base()}/trash/${id}`, { method: 'DELETE' })

  return { slug, list, byId, tree, ancestors, isInside, refresh, patchLocal, create, update, setCover, move, trash, listTrash, restore, purge }
}

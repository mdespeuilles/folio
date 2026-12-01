/** Personal favorites of the team in the URL. */
export function useFavorites() {
  const { slug, byId } = usePages()
  const all = useState<Record<string, string[]>>('favorites', () => ({}))
  const request = useRequestFetch()
  const { show } = useApiError()
  const ids = computed(() => all.value[slug.value] ?? [])
  const favorites = computed(() => ids.value.flatMap(id => byId.value.get(id) ?? []))
  const set = (team: string, list: string[]) => { all.value = { ...all.value, [team]: list } }

  const load = async () => {
    const team = slug.value
    set(team, await request<string[]>(`/api/t/${team}/favorites`))
  }
  const toggle = async (id: string) => {
    const team = slug.value
    const before = ids.value
    const on = !before.includes(id)
    set(team, on ? [...before, id] : before.filter(item => item !== id))
    try { await $fetch(`/api/t/${team}/favorites/${id}`, { method: on ? 'PUT' : 'DELETE' }) }
    catch (e) {
      set(team, before)
      show(e)
    }
  }
  return { favorites, isFavorite: (id: string) => ids.value.includes(id), load, toggle }
}

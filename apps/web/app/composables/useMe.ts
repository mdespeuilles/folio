interface Me { user: { id: string, email: string, name: string, locale: 'fr' | 'en' }, teams: TeamItem[], activeTeam: string | null }

export function useMe() {
  const me = useState<Me | null>('me', () => null)
  const request = useRequestFetch()
  const { clear } = useUserSession()

  const load = async (force = false) => {
    if (!me.value || force) me.value = await request<Me>('/api/me')
    return me.value!
  }
  const logout = async () => {
    await clear()
    me.value = null
    clearNuxtState()
    // A full reload drops every in-memory document.
    window.location.href = '/login'
  }
  return { me, load, logout }
}

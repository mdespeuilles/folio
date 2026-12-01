export interface MemberItem { id: string, name: string }

/** Members of the team in the URL, loaded once per team. */
export function useMembers() {
  const { slug } = usePages()
  const all = useState<Record<string, MemberItem[]>>('members', () => ({}))
  const load = async () => {
    const team = slug.value
    if (!all.value[team]) all.value = { ...all.value, [team]: await $fetch<MemberItem[]>(`/api/t/${team}/members`) }
  }
  return { members: computed(() => all.value[slug.value] ?? []), load }
}

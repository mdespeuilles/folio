export interface PageItem {
  id: string
  parentId: string | null
  position: number
  title: string
  icon: string
  color: string
  fullWidth: boolean
  coverFileId: string | null
  coverPosition: number
  updatedAt: string
  deletedAt: string | null
}
export interface TeamItem { id: string, name: string, slug: string, icon: string, color: string, role: 'owner' | 'admin' | 'member' | 'guest' }

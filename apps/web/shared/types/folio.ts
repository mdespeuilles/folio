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
export interface ShareItem { slug: string, enabled: boolean, includeChildren: boolean, noindex: boolean, hasPassword: boolean, expiresAt: string | null, createdAt: string }
export interface ShareInfo { share: ShareItem | null, inheritedFrom: { id: string, title: string }[], canManage: boolean }

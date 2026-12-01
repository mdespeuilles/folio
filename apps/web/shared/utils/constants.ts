export const PAGE_COLORS = {
  sky: '#00B5FF', violet: '#9327FF', orange: '#FF7A1A', green: '#1FB57A', blue: '#3D7CFF', pink: '#FF4F8B', teal: '#00A8A8', amber: '#FFB21E', lime: '#6BBF2F',
} as const
export type PageColor = keyof typeof PAGE_COLORS
export const PAGE_COLOR_NAMES = Object.keys(PAGE_COLORS) as [PageColor, ...PageColor[]]

/** Lucide icon names a user can pick for a page or a team. */
export const PAGE_ICONS = [
  'file-text', 'book-open', 'notebook-pen', 'pencil', 'square-check', 'list-todo', 'calendar', 'clock', 'rocket', 'target', 'flag', 'trophy',
  'users', 'user', 'handshake', 'message-circle', 'mail', 'phone', 'home', 'building', 'map-pin', 'plane', 'car', 'shopping-cart',
  'layers', 'kanban', 'table', 'database', 'server', 'cloud', 'code', 'terminal', 'bug', 'wrench', 'settings', 'shield',
  'key', 'lock', 'credit-card', 'receipt', 'chart-line', 'chart-pie', 'lightbulb', 'sparkles', 'star', 'heart', 'bookmark', 'tag',
  'image', 'camera', 'music', 'film', 'palette', 'graduation-cap', 'briefcase', 'folder', 'archive', 'inbox', 'globe', 'leaf',
  'coffee', 'utensils', 'dumbbell', 'gift',
] as const
export const PAGE_ICON_NAMES = [...PAGE_ICONS] as [string, ...string[]]

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'] as const
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime'] as const
export const isImageType = (type: string) => (IMAGE_TYPES as readonly string[]).includes(type)
export const isVideoType = (type: string) => (VIDEO_TYPES as readonly string[]).includes(type)
/** Images. */
export const MAX_FILE_SIZE = 25 * 1024 * 1024
/** Attachments and videos. */
export const MAX_ATTACHMENT_SIZE = 200 * 1024 * 1024
export const MIN_PASSWORD_LENGTH = 10
export const MIN_SHARE_PASSWORD_LENGTH = 6

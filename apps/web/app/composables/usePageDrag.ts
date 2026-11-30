import type { PageNode } from './usePages'

export type DropZone = 'before' | 'inside' | 'after'

/** Drag state shared by every node of the sidebar tree. */
export const usePageDrag = () => ({
  dragging: useState<string | null>('page-drag', () => null),
  target: useState<{ id: string, zone: DropZone } | null>('page-drop', () => null),
})

export function dropZone(event: DragEvent, element: HTMLElement): DropZone {
  const { top, height } = element.getBoundingClientRect()
  const ratio = (event.clientY - top) / height
  return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
}

/** Target parent and index, counted without the moved page itself (as the API expects). */
export function dropDestination(node: PageNode, zone: DropZone, siblings: PageNode[], movedId: string) {
  if (zone === 'inside') return { parentId: node.id, index: node.children.filter(child => child.id !== movedId).length }
  const others = siblings.filter(page => page.id !== movedId)
  return { parentId: node.parentId, index: others.findIndex(page => page.id === node.id) + (zone === 'after' ? 1 : 0) }
}

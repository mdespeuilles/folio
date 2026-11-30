import type { TurnIntoTarget } from '@folio/editor'

export const TURN_INTO_ICONS: Record<TurnIntoTarget, string> = {
  paragraph: 'type', heading1: 'heading-1', heading2: 'heading-2', heading3: 'heading-3', bulletList: 'list', orderedList: 'list-ordered',
  taskList: 'list-todo', details: 'chevron-right', blockquote: 'text-quote', callout: 'info', codeBlock: 'code',
}

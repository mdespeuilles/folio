import { Table as BaseTable, TableCell as BaseCell, TableHeader as BaseHeader, TableRow } from '@tiptap/extension-table'

/** Simple table: cells hold text only, so that it always has a Markdown form. */
export const TableCell = BaseCell.extend({ content: 'paragraph+' })
export const TableHeader = BaseHeader.extend({ content: 'paragraph+' })
export const Table = BaseTable.configure({ resizable: true, cellMinWidth: 60, lastColumnResizable: false })
export { TableRow }

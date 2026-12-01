import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { annotatedMarkdown, blockOutline, contentFromJson, deleteBlock, deriveContent, EditError, folioSchema, importedContent, insertBlocks, insertNodes, jsonToMarkdown, markdownToJson, readMarkdownFile, replaceBlock, replaceDocument, writeDocument } from '../src/index.ts'

// No DOM here, on purpose: this is how the server reads Markdown.
const page = (md: string) => importedContent(markdownToJson(md))
const ids = (doc: JSONContent) => (doc.content ?? []).map(node => node.attrs!.id as string)
const md = (doc: JSONContent) => jsonToMarkdown(doc).trim()
const find = (doc: JSONContent, text: string, type?: string) => blockOutline(doc).filter(block => block.text.includes(text) && (!type || block.type === type)).at(-1)!.id
const valid = (doc: JSONContent) => {
  folioSchema().nodeFromJSON(doc).check()
  const all = blockOutline(doc).map(block => block.id)
  expect(new Set(all).size).toBe(all.length)
  return doc
}

it('reads colors without a DOM; other HTML stays plain text', () => {
  for (const source of ['Un <span data-text-color="red">mot **rouge**</span> ici', 'Un <mark data-highlight="pink">mot rose</mark> et ==jaune== ici']) expect(md(page(source))).toBe(source)
  expect(md(page('<span data-text-color="evil">x</span>'))).toContain('&lt;span')
  expect(JSON.stringify(page('<script>alert(1)</script> <img src=x onerror=alert(1)>').content)).not.toMatch(/"type":"(?!paragraph|text)/)
})

describe('whole page', () => {
  const doc = page('# Titre\n\nun\n\n> [!TIP]\n> astuce\n\n- a\n- b')
  it('round trips through annotated Markdown', () => {
    expect(replaceDocument(doc, annotatedMarkdown(doc))).toEqual(doc)
  })
  it('keeps ids of unchanged blocks, with or without comments', () => {
    const next = valid(replaceDocument(doc, '# Titre\n\nnouveau\n\n- a\n- b\n\nun'))
    expect([ids(next)[0], ids(next)[2], ids(next)[3]]).toEqual([ids(doc)[0], ids(doc)[3], ids(doc)[1]])
    expect(ids(doc)).not.toContain(ids(next)[1])
  })
  it('a commented block changes but keeps its id and what Markdown cannot say', () => {
    const colored = structuredClone(doc)
    Object.assign(colored.content![2]!.attrs!, { blockBackground: 'purple', icon: 'rocket' })
    const next = valid(replaceDocument(colored, `<!-- id: ${ids(doc)[2]} -->\n> [!TIP]\n> autre\n\nfin`))
    expect(next.content![0]!.attrs).toMatchObject({ id: ids(doc)[2], blockBackground: 'purple', icon: 'rocket' })
    expect(next.content).toHaveLength(2)
  })
  it('unknown, repeated or fenced comments never break a page', () => {
    const id = ids(doc)[1]!
    const next = valid(replaceDocument(doc, `<!-- id: ${crypto.randomUUID()} -->\na\n\n<!-- id: ${id} -->\nb\n\n<!-- id: ${id} -->\nc\n\n\`\`\`\n<!-- id: ${id} -->\n\`\`\``))
    expect(ids(next)[1]).toBe(id)
    expect(md(next)).toContain(`\`\`\`\n<!-- id: ${id} -->\n\`\`\``)
    expect(md(valid(replaceDocument(doc, '')))).toBe('')
  })
})

describe('one block', () => {
  const doc = page('un\n\ndeux\n\n- a\n- b\n\n> [!NOTE]\n> dans\n\n| x | y |\n| --- | --- |\n| 1 | 2 |\n\n<details>\n<summary>T</summary>\n\nseul\n\n</details>')
  it('is replaced by one or several, the first keeps the id', () => {
    const id = find(doc, 'deux', 'paragraph')
    const next = valid(replaceBlock(doc, id, '## Titre\n\nsuite'))
    expect(next.content![1]).toMatchObject({ type: 'heading', attrs: { id } })
    expect(next.content![2]).toMatchObject({ type: 'paragraph' })
  })
  it('inside a list, a callout or a toggle', () => {
    const item = find(doc, 'b', 'listItem')
    expect(md(valid(replaceBlock(doc, item, '- c\n- d')))).toContain('- a\n- c\n- d')
    expect(md(valid(replaceBlock(doc, item, 'simple')))).toContain('- a\n- simple')
    expect(md(valid(replaceBlock(doc, find(doc, 'dans', 'paragraph'), '**fort**')))).toContain('> [!NOTE]\n> **fort**')
    expect(md(valid(insertBlocks(doc, { after: find(doc, 'a', 'listItem') }, 'milieu').doc))).toContain('- a\n- milieu\n- b')
    expect(md(valid(insertBlocks(doc, { before: find(doc, 'seul', 'paragraph') }, '- x').doc))).toContain('<summary>T</summary>\n\n- x\n\nseul')
  })
  it('refuses what does not fit, and says why', () => {
    const cell = blockOutline(doc).find(block => block.type === 'tableCell')!.id
    const inCell = blockOutline(doc).find(block => block.type === 'paragraph' && block.parent === cell)!.id
    const cases: [() => unknown, RegExp][] = [
      [() => replaceBlock(doc, crypto.randomUUID(), 'x'), /No block/],
      [() => replaceBlock(doc, cell, 'x'), /tableCell/],
      [() => replaceBlock(doc, inCell, '# titre'), /cannot contain/],
      [() => replaceBlock(doc, ids(doc)[0]!, ''), /delete_block|empty/i],
      [() => deleteBlock(doc, cell), /tableCell/],
      [() => insertBlocks(doc, { after: cell }, 'x'), /next to/],
    ]
    for (const [run, message] of cases) {
      expect(run).toThrow(EditError)
      expect(run).toThrow(message)
    }
  })
  it('insertion at both ends, before an empty last line', () => {
    const open = page('un')
    open.content!.push({ type: 'paragraph', attrs: { id: crypto.randomUUID() } })
    const { doc: next, ids: added } = insertBlocks(open, 'end', 'deux\n\n- a\n- b')
    expect(valid(next).content!.map(node => node.type)).toEqual(['paragraph', 'paragraph', 'bulletList', 'paragraph'])
    expect(added).toEqual(ids(next).slice(1, 3))
    expect(md(valid(insertBlocks(open, 'start', 'zéro').doc)).startsWith('zéro')).toBe(true)
    expect(valid(insertBlocks({ type: 'doc', content: [{ type: 'paragraph', attrs: { id: crypto.randomUUID() } }] }, 'end', 'seul').doc).content).toHaveLength(1)
  })
  it('a block that is not Markdown', () => {
    const databaseId = crypto.randomUUID()
    const block = { type: 'database', attrs: { databaseId, label: 'Projets' } }
    const open = page('un\n\n- a')
    const { doc: next, ids: added } = insertNodes(open, { after: ids(open)[0]! }, [block])
    expect(valid(next).content!.map(node => node.type)).toEqual(['paragraph', 'database', 'bulletList'])
    expect(next.content![1]!.attrs).toMatchObject({ id: added[0], databaseId })
    expect(() => insertNodes(open, { after: crypto.randomUUID() }, [block])).toThrow(EditError)
  })
  it('deletion leaves nothing empty behind', () => {
    let next = valid(deleteBlock(doc, find(doc, 'a', 'listItem')))
    next = valid(deleteBlock(next, find(next, 'b', 'listItem')))
    expect(next.content!.some(node => node.type === 'bulletList')).toBe(false)
    expect(valid(deleteBlock(doc, find(doc, 'dans', 'paragraph'))).content!.some(node => node.type === 'callout')).toBe(false)
    const toggle = valid(deleteBlock(doc, find(doc, 'seul', 'paragraph')))
    expect(toggle.content!.some(node => node.type === 'details')).toBe(true)
    let one = page('seul')
    one = valid(deleteBlock(one, ids(one)[0]!))
    expect(one.content).toMatchObject([{ type: 'paragraph' }])
  })
})

it('a shared document only changes where it differs', () => {
  const doc = page('un\n\ndeux **gras**\n\n- a')
  const server = new Y.Doc()
  Y.applyUpdate(server, contentFromJson(doc).ydoc)
  const other = new Y.Doc()
  Y.applyUpdate(other, Y.encodeStateAsUpdate(server))
  const typed = other.getXmlFragment('default').get(0) as Y.XmlElement
  ;(typed.get(0) as Y.XmlText).insert(2, ' tapé')
  writeDocument(server, replaceBlock(doc, ids(doc)[1]!, 'changé'))
  // Someone typed in the first block meanwhile: both survive.
  Y.applyUpdate(server, Y.encodeStateAsUpdate(other))
  const merged = deriveContent(server).contentJson as JSONContent
  expect(md(merged)).toBe('un tapé\n\nchangé\n\n- a')
  expect(ids(merged)).toEqual(ids(doc))
})

describe('columns', () => {
  const row = (...columns: string[]) => `<!-- columns -->\n\n${columns.map(text => `<!-- column -->\n\n${text}`).join('\n\n')}\n\n<!-- /columns -->`
  const image = (n: number) => `![l${n}](folio-file:0b5f1c7e-0000-4000-8000-00000000000${n})`
  const doc = page('un')
  it('are inserted, replace a block, and survive a rewrite', () => {
    const source = row(image(1), image(2))
    const { doc: next, ids: added } = insertBlocks(doc, 'end', source)
    expect(valid(next).content![1]).toMatchObject({ type: 'columns', attrs: { id: added[0] }, content: [{ type: 'column', content: [{ type: 'image' }] }, { type: 'column', content: [{ type: 'image' }] }] })
    expect(added).toHaveLength(1)
    expect(replaceDocument(next, annotatedMarkdown(next))).toEqual(next)
    expect(md(valid(replaceBlock(doc, ids(doc)[0]!, source)))).toBe(source)
    expect(valid(replaceDocument(doc, source.replaceAll('\n\n', '\n'))).content![0]!.type).toBe('columns')
  })
  it('that are badly written are refused, with the right way', () => {
    const wrong = ['<!-- columns -->\n\n<!-- column -->\n\na', '<!-- columns -->\n\nperdu\n\n<!-- column -->\n\na\n\n<!-- column -->\n\nb\n\n<!-- /columns -->', '<!--columns-->\n\na\n\n<!--/columns-->', `- a\n\n<!-- column -->`, `<!-- columns -->\n\n<!-- id: ${ids(doc)[0]} -->\n<!-- column -->\n\na\n\n<!-- /columns -->`]
    for (const source of wrong) {
      for (const run of [() => insertBlocks(doc, 'end', source), () => replaceBlock(doc, ids(doc)[0]!, source), () => replaceDocument(doc, source)]) {
        // An id comment only has a meaning in a whole page.
        expect(run).toThrow(EditError)
        expect(run).toThrow(/<!-- \/columns -->/)
      }
    }
  })
  it('are 2 to 5, except for rows the page already has', () => {
    for (const count of [1, 6]) {
      const source = row(...Array.from({ length: count }, (_, i) => `c${i}`))
      expect(() => insertBlocks(doc, 'end', source)).toThrow(/2 to 5/)
      expect(() => insertBlocks(doc, 'end', `> ${row('x', source).replaceAll('\n', '\n> ')}`)).toThrow(EditError)
      const old = page(source)
      expect(replaceDocument(old, `${annotatedMarkdown(old)}\n\nsuite`).content).toHaveLength(2)
      expect(replaceDocument(old, `${source}\n\nsuite`).content).toHaveLength(2)
    }
  })
  it('a text about them is not one', () => {
    const open = page('Écrire `<!-- columns -->` ou \\<!-- column -->\n\n```\n<!-- columns -->\n```')
    expect(replaceDocument(open, annotatedMarkdown(open))).toEqual(open)
    expect(valid(insertBlocks(open, 'end', 'voir `<!-- /columns -->`').doc).content).toHaveLength(3)
  })
})

it('inline code keeps no other mark, except that a link wins', () => {
  const doc = page('du **`gras`**, *`italique`*, **avant `milieu` après**, [`lien`](https://example.com)\n\n- ~~`x`~~\n\n| **`a`** |\n| --- |\n| `b` |')
  expect(md(valid(doc))).toContain('du `gras`, `italique`, **avant** `milieu` **après**, [lien](https://example.com)')
  expect(md(doc)).toContain('- `x`')
  expect(valid(insertBlocks(doc, 'end', '**`code`**').doc).content).toHaveLength(4)
  expect(readMarkdownFile('a.md', '**`code`**').content.content![0]).toMatchObject({ content: [{ text: 'code', marks: [{ type: 'code' }] }] })
})

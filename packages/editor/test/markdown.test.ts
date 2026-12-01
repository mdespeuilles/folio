// @vitest-environment happy-dom
import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { appendBlocks, contentFromJson, deriveContent, embedTarget, folioSchema, FULL_RECT, headingSections, importedContent, jsonToMarkdown, jsonToText, looksLikeMarkdown, markdownToJson, moveCrop, parseCrop, parseImageWidth, readMarkdownFile, referencedFiles, resizeCrop, stripMathDelimiters } from '../src/index.ts'

const roundTrip = (md: string) => jsonToMarkdown(markdownToJson(md)).trim()
const types = (doc: JSONContent) => (doc.content ?? []).map(n => n.type)

const cases: Record<string, string> = {}

describe('markdown round trip', () => {
  Object.assign(cases, {
    'paragraph with marks': 'Du **gras**, *italique*, ++souligné++, ~~barré~~, `code`, ==surligné== et [lien](https://example.com).',
    'headings': '# Un\n\n## Deux\n\n### Trois',
    'blockquote': '> Le bon outil\n>\n> sur deux paragraphes',
    'quote with a source': '> Le bon outil\n>\n> — Un sage',
    'bullet list': '- un\n- deux\n  - deux a\n  - deux b\n- trois',
    'ordered list': '1. un\n2. deux\n3. trois',
    'task list': '- [x] fait\n- [ ] à faire',
    'callouts': '> [!NOTE]\n> Information\n\n> [!WARNING]\n> Attention\n\n> [!TIP]\n> Astuce\n\n> [!CAUTION]\n> Danger',
    'callout with blocks': '> [!TIP]\n> Premier\n>\n> - a\n> - b',
    'code block': '```typescript\nconst a = 1\n\nreturn a\n```',
    'equation': '$$\n\\text{TJM} \\times j\n$$',
    'separator': 'avant\n\n---\n\naprès',
    'image': '![Légende](folio-file:0b5f1c7e-0000-4000-8000-000000000000)',
    'resized and cropped image': '![Légende](folio-file:0b5f1c7e-0000-4000-8000-000000000000 "width=400 crop=0.1,0.2,0.5,0.5,1.33")',
    'attachment': '[Cahier [v2].pdf](folio-file:0b5f1c7e-0000-4000-8000-000000000000 "folio:file size=2400 mime=application/pdf")'.replace('[v2]', '\\[v2\\]'),
    'bookmark': '[Tiptap](https://tiptap.dev/ "folio:bookmark | Un éditeur”s")',
    'embed': '[https://youtu.be/abc](https://youtu.be/abc "folio:embed")',
    'uploaded video': '[demo.mp4](folio-file:0b5f1c7e-0000-4000-8000-000000000000 "folio:embed")',
    'page link': '[Stack technique](folio-page:0b5f1c7e-0000-4000-8000-000000000000 "folio:page")',
    'database': '[Projets](folio-database:0b5f1c7e-0000-4000-8000-000000000000 "folio:database")',
    'table of contents': '[TOC]',
    'mentions': 'Voir [@Maxence](folio-user:0b5f1c7e-0000-4000-8000-000000000000), [Stack](folio-page:0b5f1c7e-0000-4000-8000-000000000000) et [12 déc.](folio-date:2026-12-12).',
    'columns': '<!-- columns -->\n\n<!-- column -->\n\nAvant\n\n- a\n- b\n\n<!-- column 1.5 -->\n\nAprès\n\n<!-- /columns -->',
    'nested columns': '<!-- columns -->\n\n<!-- column -->\n\n<!-- columns -->\n\n<!-- column -->\n\na\n\n<!-- column -->\n\nb\n\n<!-- /columns -->\n\n<!-- column -->\n\nc\n\n<!-- /columns -->',
    'details': '<details>\n<summary>Titre</summary>\n\nContenu **gras**\n\n- a\n- b\n\n</details>',
    'nested details': '<details>\n<summary>A</summary>\n\n<details>\n<summary>B</summary>\n\nfond\n\n</details>\n\n</details>',
    'text color': 'Un <span data-text-color="red">mot rouge</span> ici',
    'colored highlight': 'Un <mark data-highlight="pink">mot rose</mark> ici',
  })
  for (const [name, md] of Object.entries(cases)) {
    it(name, () => {
      expect(roundTrip(md)).toBe(md)
      // What the parser produces is valid against the shared schema.
      folioSchema().nodeFromJSON(markdownToJson(md)).check()
    })
  }

  it('keeps callout variants', () => {
    const doc = markdownToJson(cases.callouts!)
    expect(doc.content!.map(n => n.attrs?.variant)).toEqual(['info', 'warning', 'tip', 'danger'])
  })
  it('a plain blockquote is not a callout', () => expect(types(markdownToJson('> citation'))).toEqual(['blockquote']))
  it('lifts inline images to blocks', () => {
    expect(types(markdownToJson('avant ![x](https://e.com/a.png) après'))).toEqual(['paragraph', 'image', 'paragraph'])
  })
})

describe('derived content', () => {
  it('gives every block a unique id in a new page', () => {
    const { contentJson } = contentFromJson()
    expect((contentJson as JSONContent).content![0]!.attrs!.id).toMatch(/^[0-9a-f-]{36}$/)
  })
  it('survives the Yjs round trip', () => {
    const doc = markdownToJson('# Titre\n\n- [x] fait\n\n> [!TIP]\n> Astuce\n\n```js\na()\n```')
    const { contentJson } = contentFromJson(doc)
    expect(jsonToMarkdown(contentJson as JSONContent)).toBe(jsonToMarkdown(doc))
  })
  it('extracts searchable text and strips NUL', () => {
    const { contentText } = contentFromJson({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a\u0000b' }] }, { type: 'equation', attrs: { latex: 'x^2' } }] })
    expect(contentText).toBe('ab\nx^2')
    expect(jsonToText(markdownToJson('# T\n\n- a\n- b'))).toBe('T\na\nb')
  })
})

it('detects markdown', () => {
  for (const md of ['# Titre', '- a\n- b', 'du **gras**', '```\nx\n```']) expect(looksLikeMarkdown(md)).toBe(true)
  for (const text of ['Bonjour, ça va ?', 'a * b * c', '2 - 1 = 1', 'prix : 5$']) expect(looksLikeMarkdown(text)).toBe(false)
})

describe('equation delimiters', () => {
  it('are removed from pasted sources', () => {
    for (const source of ['E = mc^2', '\\[ E = mc^2 \\]', '$$E = mc^2$$', '$E = mc^2$', '\\( E = mc^2 \\)', '\\[\nE = mc^2\n\\]']) {
      expect(stripMathDelimiters(source)).toBe('E = mc^2')
    }
    expect(stripMathDelimiters('\\left[ a \\right]')).toBe('\\left[ a \\right]')
  })
  it('\\[ … \\] is an equation block in Markdown', () => {
    expect(looksLikeMarkdown('\\[ E = mc^2 \\]')).toBe(true)
    const doc = markdownToJson('avant\n\n\\[\nE = mc^2\n\\]\n\naprès')
    expect(types(doc)).toEqual(['paragraph', 'equation', 'paragraph'])
    expect(doc.content![1]!.attrs!.latex).toBe('E = mc^2')
  })
})

describe('image crop', () => {
  it('rejects invalid values', () => {
    for (const value of [null, '', 'a', '0,0,1', '0,0,2,1,1', '0,0,0,1,1', '-1,0,1,1,1', '0,0,1,1,0']) expect(parseCrop(value)).toBeNull()
    expect(parseCrop('0.1,0.2,0.5,0.5,1.33')).toEqual({ x: 0.1, y: 0.2, width: 0.5, height: 0.5, ratio: 1.33 })
    for (const value of [null, '', 'x', '10', '1e9']) expect(parseImageWidth(value)).toBeNull()
  })
  it('stays inside the image', () => {
    expect(moveCrop({ x: 0.5, y: 0, width: 0.5, height: 0.5 }, 1, -1)).toEqual({ x: 0.5, y: 0, width: 0.5, height: 0.5 })
    expect(resizeCrop(FULL_RECT, 'se', -0.5, -0.25)).toEqual({ x: 0, y: 0, width: 0.5, height: 0.75 })
    const tiny = resizeCrop(FULL_RECT, 'nw', 5, 5)
    expect(tiny.width).toBeCloseTo(0.05)
    expect(tiny.x + tiny.width).toBeCloseTo(1)
  })
})

describe('tables', () => {
  it('keeps cells, marks and pipes', () => {
    const doc = markdownToJson('| Service | Port |\n| --- | --- |\n| **App** web | 3000 |\n| a \\| b | 5432 |')
    expect(types(doc)).toEqual(['table'])
    folioSchema().nodeFromJSON(doc).check()
    expect(doc.content![0]!.content![0]!.content!.map(cell => cell.type)).toEqual(['tableHeader', 'tableHeader'])
    const again = markdownToJson(jsonToMarkdown(doc))
    expect(jsonToText(again)).toBe('Service\nPort\nApp web\n3000\na | b\n5432')
  })
})

describe('embeds', () => {
  it('rebuilds the address of known players only', () => {
    expect(embedTarget('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s')?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=65')
    expect(embedTarget('https://youtu.be/dQw4w9WgXcQ')?.provider).toBe('YouTube')
    expect(embedTarget('https://vimeo.com/123456/abcdef1234')?.src).toBe('https://player.vimeo.com/video/123456?dnt=1&h=abcdef1234')
    expect(embedTarget('https://www.loom.com/share/0123456789abcdef')?.src).toBe('https://www.loom.com/embed/0123456789abcdef')
    expect(embedTarget('https://www.figma.com/design/AbC123/Nom?node-id=1-2')?.src).toContain('embed_host=folio')
    for (const url of ['javascript:alert(1)', 'https://evil.example/embed', 'https://youtube.com.evil.example/watch?v=a', 'https://www.youtube.com/watch?v="><script>', 'data:text/html,x', null]) expect(embedTarget(url)).toBeNull()
  })
})

describe('import', () => {
  it('takes the title from the front matter, the first heading or the file name', () => {
    expect(readMarkdownFile('notes.md', '# Titre\n\nTexte')).toMatchObject({ title: 'Titre', content: { content: [{ type: 'paragraph' }] } })
    expect(readMarkdownFile('notes.md', '---\ntitle: "Autre"\ntags: [a]\n---\n\nTexte').title).toBe('Autre')
    expect(readMarkdownFile('Mes notes.markdown', 'Texte').title).toBe('Mes notes')
    expect(types(readMarkdownFile('a.md', '---\n\nTexte\n\n---\n').content)).toEqual(['horizontalRule', 'paragraph', 'horizontalRule'])
    expect(types(readMarkdownFile('a.md', '# Seul').content)).toEqual(['paragraph'])
  })
  it('gives fresh ids, drops unsafe links, refuses what is not in the schema', () => {
    const link = (href: string): JSONContent => ({ type: 'paragraph', attrs: { id: 'x' }, content: [{ type: 'text', text: 'a', marks: [{ type: 'link', attrs: { href } }] }] })
    const doc = importedContent({ type: 'doc', content: [link('javascript:alert(1)'), link('https://a.b')] })
    expect(doc.content!.map(node => node.content![0]!.marks!.length)).toEqual([0, 1])
    expect(new Set(doc.content!.map(node => node.attrs!.id)).size).toBe(2)
    expect(() => importedContent({ type: 'doc', content: [{ type: 'script' }] })).toThrow()
    expect(() => importedContent({ type: 'doc', content: [] })).toThrow()
    let deep: JSONContent = { type: 'paragraph' }
    for (let i = 0; i < 200; i++) deep = { type: 'blockquote', content: [deep] }
    expect(() => importedContent({ type: 'doc', content: [deep] })).toThrow('too deep')
  })
  it('lists the stored files', () => {
    expect(referencedFiles(markdownToJson(`${cases.attachment}\n\n${cases.image}`))).toEqual(['0b5f1c7e-0000-4000-8000-000000000000'])
  })
})

describe('quote source', () => {
  it('is an attribute, found by the search', () => {
    const doc = markdownToJson('> Bien dit\n>\n> — Un sage')
    expect(doc.content![0]).toMatchObject({ type: 'blockquote', attrs: { source: 'Un sage' }, content: [{ type: 'paragraph' }] })
    expect(jsonToText(doc)).toBe('Bien dit\nUn sage')
  })
  it('never takes the only paragraph of a quote', () => {
    expect(markdownToJson('> — Seul').content![0]!.content).toHaveLength(1)
  })
})

describe('folding', () => {
  it('a section goes up to the next heading of the same level or above', () => {
    const doc = folioSchema().nodeFromJSON(importedContent(markdownToJson('# A\n\na\n\n## B\n\nb\n\n## C\n\nc\n\n# D\n\n# E\n\ne')))
    const held = headingSections(doc).map(section => doc.textBetween(section.from, section.to, ' '))
    expect(held).toEqual(['a B b C c', 'b', 'c', 'e'])
  })
})

describe('moving blocks to another document', () => {
  it('appends them before the empty line, with marks, ids and nesting', () => {
    const target = new Y.Doc()
    Y.applyUpdate(target, contentFromJson(markdownToJson('début')).ydoc)
    const last = new Y.XmlElement('paragraph')
    target.getXmlFragment('default').insert(1, [last])
    const moved = folioSchema().nodeFromJSON(importedContent(markdownToJson('un **mot**\n\n- a\n  - b\n\n| x | y |\n| --- | --- |\n| 1 | 2 |')))
    const blocks: typeof moved[] = []
    moved.forEach(node => blocks.push(node))
    appendBlocks(target, blocks)
    const json = deriveContent(target).contentJson as JSONContent
    expect(types(json)).toEqual(['paragraph', 'paragraph', 'bulletList', 'table', 'paragraph'])
    expect(jsonToMarkdown({ ...json, content: json.content!.slice(1, 4) })).toContain('un **mot**\n\n- a\n  - b')
    expect(json.content![1]!.attrs!.id).toBe(blocks[0]!.attrs.id)
    folioSchema().nodeFromJSON(json).check()
  })
})

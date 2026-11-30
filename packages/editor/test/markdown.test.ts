// @vitest-environment happy-dom
import type { JSONContent } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { contentFromJson, folioSchema, jsonToMarkdown, jsonToText, looksLikeMarkdown, markdownToJson } from '../src/index.ts'

const roundTrip = (md: string) => jsonToMarkdown(markdownToJson(md)).trim()
const types = (doc: JSONContent) => (doc.content ?? []).map(n => n.type)

describe('markdown round trip', () => {
  const cases: Record<string, string> = {
    'paragraph with marks': 'Du **gras**, *italique*, ++souligné++, ~~barré~~, `code`, ==surligné== et [lien](https://example.com).',
    'headings': '# Un\n\n## Deux\n\n### Trois',
    'blockquote': '> Le bon outil\n>\n> sur deux paragraphes',
    'bullet list': '- un\n- deux\n  - deux a\n  - deux b\n- trois',
    'ordered list': '1. un\n2. deux\n3. trois',
    'task list': '- [x] fait\n- [ ] à faire',
    'callouts': '> [!NOTE]\n> Information\n\n> [!WARNING]\n> Attention\n\n> [!TIP]\n> Astuce\n\n> [!CAUTION]\n> Danger',
    'callout with blocks': '> [!TIP]\n> Premier\n>\n> - a\n> - b',
    'code block': '```typescript\nconst a = 1\n\nreturn a\n```',
    'equation': '$$\n\\text{TJM} \\times j\n$$',
    'separator': 'avant\n\n---\n\naprès',
    'image': '![Légende](folio-file:0b5f1c7e-0000-4000-8000-000000000000)',
    'details': '<details>\n<summary>Titre</summary>\n\nContenu **gras**\n\n- a\n- b\n\n</details>',
    'nested details': '<details>\n<summary>A</summary>\n\n<details>\n<summary>B</summary>\n\nfond\n\n</details>\n\n</details>',
    'text color': 'Un <span data-text-color="red">mot rouge</span> ici',
    'colored highlight': 'Un <mark data-highlight="pink">mot rose</mark> ici',
  }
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

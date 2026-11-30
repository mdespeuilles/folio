/** Both languages must have the same keys, every key used must exist, and no key may be empty. */
import { globSync, readFileSync } from 'node:fs'

const flatten = (value: object, prefix = ''): Record<string, string> => Object.assign({}, ...Object.entries(value).map(([key, child]) =>
  typeof child === 'object' ? flatten(child, `${prefix}${key}.`) : { [prefix + key]: child as string }))
const load = (code: string) => flatten(JSON.parse(readFileSync(`apps/web/i18n/locales/${code}.json`, 'utf8')))
const fr = load('fr')
const en = load('en')
const problems: string[] = []

for (const key of Object.keys(fr)) if (!(key in en)) problems.push(`en: missing ${key}`)
for (const key of Object.keys(en)) if (!(key in fr)) problems.push(`fr: missing ${key}`)
for (const [code, texts] of [['fr', fr], ['en', en]] as const) for (const [key, text] of Object.entries(texts)) if (!text.trim()) problems.push(`${code}: empty ${key}`)

const files = globSync(['apps/web/app/**/*.{vue,ts}', 'packages/editor/src/**/*.{vue,ts}'])
for (const file of files) {
  const source = readFileSync(file, 'utf8')
  for (const [, key] of source.matchAll(/\bt\(\s*'([\w.]+)'/g)) if (!(key! in fr)) problems.push(`${file}: unknown key ${key}`)
}
// Every error code thrown by the API has a message.
for (const file of globSync('apps/web/server/**/*.ts')) {
  for (const [, code] of readFileSync(file, 'utf8').matchAll(/apiError\(\d+, '(\w+)'\)/g)) if (!(`errors.${code}` in fr)) problems.push(`${file}: no message for ${code}`)
}
// Slash menu entries.
const blocks = readFileSync('packages/editor/src/blocks.ts', 'utf8')
for (const [, id] of blocks.matchAll(/\{ id: '(\w+)'/g)) {
  for (const part of ['label', 'hint', 'shortcut', 'keywords']) if (!(`editor.blocks.${id}.${part}` in fr)) problems.push(`slash menu: missing ${id}.${part}`)
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`i18n: ${Object.keys(fr).length} keys, fr and en in sync`)

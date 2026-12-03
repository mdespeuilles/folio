/** Fails when an installed package has a license outside the allowed list. Exceptions are documented in docs/decisions.md. */
import { execFileSync } from 'node:child_process'

const ALLOWED = new Set(['MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'BlueOak-1.0.0'])
const EXCEPTIONS: Record<string, string> = {
  'lightningcss': 'MPL-2.0, Tailwind build tool, not shipped',
  'lightningcss-linux-x64-gnu': 'MPL-2.0, Tailwind build tool, not shipped',
  'lightningcss-linux-x64-musl': 'MPL-2.0, Tailwind build tool, not shipped',
  'lightningcss-darwin-arm64': 'MPL-2.0, Tailwind build tool, not shipped (development on a Mac)',
  'caniuse-lite': 'CC-BY-4.0 data, build only (Nuxt)',
  'argparse': 'Python-2.0 (permissive), build only (@nuxtjs/i18n)',
  'tosource': 'zlib (permissive, LICENSE file), build only (@nuxtjs/i18n)',
  '@speed-highlight/core': 'CC0-1.0, Nuxt error page',
  'vaul-vue': 'no license field in package.json, repository is MIT (Nuxt UI)',
  'mdn-data': 'CC0-1.0 data, lint only',
  'spdx-exceptions': 'CC-BY-3.0 data, lint only',
  'spdx-license-ids': 'CC0-1.0 data, lint only',
}
const ok = (license: string): boolean => {
  const expression = license.replace(/[()]/g, '')
  if (expression.includes(' OR ')) return expression.split(' OR ').some(ok)
  if (expression.includes(' AND ')) return expression.split(' AND ').every(ok)
  return ALLOWED.has(expression.trim())
}
const report = JSON.parse(execFileSync('pnpm', ['licenses', 'list', '--json', '-r'], { encoding: 'utf8', maxBuffer: 64e6 })) as Record<string, { name: string, versions: string[] }[]>
const bad = Object.entries(report).flatMap(([license, packages]) => (ok(license) ? [] : packages.filter(p => !(p.name in EXCEPTIONS)).map(p => `${p.name}@${p.versions} ${license}`)))
if (bad.length) {
  console.error(`Unexpected licenses:\n${bad.sort().join('\n')}`)
  process.exit(1)
}
console.log(`licenses: ${Object.values(report).flat().length} packages checked`)

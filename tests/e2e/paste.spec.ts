import { expect, test } from '../support/fixtures.ts'

test('paste from Notion (HTML)', async ({ folio }) => {
  await folio.newPage()
  await folio.paste({
    'text/plain': 'ignored',
    'text/html': `<meta charset='utf-8'><!-- notionvc: 1234 --><h1>Procédure</h1><p>Un texte <strong>gras</strong>, <em>italique</em> et <a href="https://example.com">lien</a>.</p>
      <ul><li>Un<ul><li>Imbriqué</li></ul></li><li>Deux</li></ul><ol><li>Premier</li><li>Second</li></ol>
      <ul><li><input type="checkbox" checked> Fait</li><li><input type="checkbox"> À faire</li></ul>
      <blockquote>Une citation</blockquote><aside>💡 Une astuce</aside><pre><code class="language-javascript">const a = 1\nconst b = 2</code></pre><hr>
      <details><summary>Déplier</summary><p>Contenu caché</p></details><p>Fin</p>`,
  })
  const doc = folio.editor
  await expect(doc.locator('h1')).toHaveText('Procédure')
  await expect(doc.locator('strong')).toHaveText('gras')
  await expect(doc.locator('a')).toHaveAttribute('href', 'https://example.com')
  await expect(doc.locator('ul ul li')).toHaveText('Imbriqué')
  await expect(doc.locator('ol li')).toHaveText(['Premier', 'Second'])
  await expect(doc.locator('li[data-checked="true"]')).toContainText('Fait')
  await expect(doc.locator('li[data-checked="false"]')).toContainText('À faire')
  await expect(doc.locator('blockquote')).toHaveText('Une citation')
  await expect(doc.locator('.folio-callout')).toContainText('Une astuce')
  await expect(doc.locator('.folio-code code')).toHaveText('const a = 1\nconst b = 2')
  await expect(doc.locator('.folio-code select')).toHaveValue('javascript')
  await expect(doc.locator('hr')).toHaveCount(1)
  await expect(doc.locator('[data-type="details"] summary')).toHaveText('Déplier')
  await expect(doc.locator('[data-type="detailsContent"]')).toContainText('Contenu caché')
})

test('paste from Google Docs (HTML)', async ({ folio }) => {
  await folio.newPage()
  await folio.paste({
    'text/plain': 'ignored',
    'text/html': `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-abc"><h2 dir="ltr"><span style="font-weight:400;">Compte rendu</span></h2>
      <p dir="ltr"><span style="font-weight:400;">Normal </span><span style="font-weight:700;">gras</span><span style="font-style:italic;"> italique</span><span style="text-decoration:underline;"> souligné</span></p><br>
      <ul><li dir="ltr" aria-level="1"><p dir="ltr"><span style="font-weight:400;">Un</span></p></li><ul><li dir="ltr" aria-level="2"><p dir="ltr"><span style="font-weight:400;">Sous-point</span></p></li></ul><li dir="ltr"><p><span>Deux</span></p></li></ul>
      <ul><li role="checkbox" aria-checked="true"><img aria-roledescription="checkbox" src="data:image/png;base64,iVBORw0KGgo="><p><span>Coché</span></p></li></ul></b>`,
  })
  const doc = folio.editor
  await expect(doc.locator('h2')).toHaveText('Compte rendu')
  await expect(doc.locator('strong')).toHaveText(['gras'])
  await expect(doc.locator('em')).toHaveText(' italique')
  await expect(doc.locator('u')).toHaveText(' souligné')
  await expect(doc.locator('ul ul li')).toHaveText('Sous-point')
  await expect(doc.locator('li[data-checked="true"]')).toContainText('Coché')
  await expect(doc.locator('.folio-image')).toHaveCount(0)
})

test('paste raw Markdown', async ({ folio }) => {
  await folio.newPage()
  await folio.paste({ 'text/plain': '# Titre\n\nDu **gras** et `code`.\n\n- [x] fait\n- [ ] à faire\n\n1. un\n2. deux\n\n> [!WARNING]\n> Attention\n\n```ts\nconst a = 1\n```\n\n$$\nx^2\n$$\n\n---\n\nFin' })
  const doc = folio.editor
  await expect(doc.locator('h1')).toHaveText('Titre')
  await expect(doc.locator('strong')).toHaveText('gras')
  await expect(doc.locator('li[data-checked]')).toHaveCount(2)
  await expect(doc.locator('ol li')).toHaveCount(2)
  await expect(doc.locator('.folio-callout[data-variant="warning"]')).toContainText('Attention')
  await expect(doc.locator('.folio-code code')).toHaveText('const a = 1')
  await expect(doc.locator('.katex').first()).toBeVisible()
  await expect(doc.locator('hr')).toHaveCount(1)
})

test('paste plain text', async ({ folio }) => {
  await folio.newPage()
  await folio.paste({ 'text/plain': 'Première ligne\nDeuxième ligne\n\nTroisième * 2 = 6' })
  await expect(folio.editor.locator('> p', { hasText: 'ligne' })).toHaveText(['Première ligne', 'Deuxième ligne'])
  await expect(folio.editor).toContainText('Troisième * 2 = 6')
})

test('pasting Markdown inside a code block stays plain', async ({ folio }) => {
  await folio.newPage()
  await folio.slash('code')
  await folio.paste({ 'text/plain': '# pas un titre' })
  await expect(folio.editor.locator('.folio-code code')).toHaveText('# pas un titre')
})

test('external image that cannot be imported leaves a placeholder, never a remote URL', async ({ folio, page }) => {
  await page.route('https://images.invalid/**', route => route.abort())
  await folio.newPage()
  await folio.paste({ 'text/html': '<p>avant</p><img src="https://images.invalid/a.png"><p>après</p>' })
  await expect(folio.editor.locator('.folio-image')).toContainText('Image externe non importée')
  await expect(folio.editor.locator('.folio-image img')).toHaveCount(0)
})

import { expect, test } from '../support/fixtures.ts'

test('every step 1 block can be inserted from the slash menu and survives a reload', async ({ folio, page }) => {
  await folio.newPage('Catalogue')
  await folio.type('Intro')
  for (const [query, text, exit] of [
    ['h1', 'Grand titre', ['Enter']],
    ['h2', 'Section', ['Enter']],
    ['h3', 'Sous-section', ['Enter']],
    ['citation', 'Bien dit', ['Enter', 'Enter']],
    ['puces', 'Puce', ['Enter', 'Enter']],
    ['numeros', 'Numéro', ['Enter', 'Enter']],
    ['todo', 'Tâche', ['Enter', 'Enter']],
    ['encadre', 'Attention', ['Enter', 'Enter']],
    ['code', 'const a = 1', ['Control+Enter']],
  ] as [string, string, string[]][]) {
    await folio.press('Enter')
    await folio.slash(query)
    await folio.type(text)
    if (exit.length === 1) continue
    await folio.press('Enter')
    if (exit.length === 2) await folio.press('Backspace')
  }
  await expect(folio.editor.locator('h1')).toHaveText('Grand titre')
  await expect(folio.editor.locator('h2')).toHaveText('Section')
  await expect(folio.editor.locator('h3')).toHaveText('Sous-section')
  await expect(folio.editor.locator('blockquote')).toContainText('Bien dit')
  await expect(folio.editor.locator('ul:not([data-type]) li').first()).toHaveText('Puce')
  await expect(folio.editor.locator('ol li').first()).toHaveText('Numéro')
  await expect(folio.editor.locator('li[data-checked]').first()).toContainText('Tâche')
  await expect(folio.editor.locator('.folio-callout')).toContainText('Attention')
  await expect(folio.editor.locator('.folio-code code')).toHaveText('const a = 1')
  await folio.saved()
  const html = await folio.editor.textContent()
  await page.reload()
  await folio.editor.waitFor()
  expect(await folio.editor.textContent()).toBe(html)
})

test('toggle, equation and divider', async ({ folio, page }) => {
  await folio.newPage()
  await folio.slash('deplier')
  await folio.type('Pourquoi')
  await expect(folio.editor.locator('[data-type="details"] summary')).toHaveText('Pourquoi')
  await folio.press('Enter')
  await folio.type('Parce que')
  await expect(folio.editor.locator('[data-type="detailsContent"]')).toContainText('Parce que')
  await folio.editor.locator('[data-type="details"] > button').click()
  await expect(folio.editor.locator('[data-type="detailsContent"]')).toBeHidden()

  await folio.editor.locator('> p').last().click()
  await folio.slash('equation')
  await page.getByLabel('Source LaTeX').fill('x^2')
  await page.getByRole('button', { name: 'Terminé' }).click()
  await expect(folio.editor.locator('.katex').first()).toBeVisible()

  await folio.editor.locator('> p').last().click()
  await folio.slash('separateur')
  await expect(folio.editor.locator('hr')).toHaveCount(1)
})

test('markdown shortcuts while typing', async ({ folio }) => {
  await folio.newPage()
  await folio.type('# Titre')
  await folio.press('Enter')
  await folio.type('[ ] tâche')
  await folio.press('Enter', 'Enter')
  await folio.type('- puce **gras** fin')
  await expect(folio.editor.locator('h1')).toHaveText('Titre')
  await expect(folio.editor.locator('li[data-checked]')).toHaveCount(1)
  await expect(folio.editor.locator('ul strong')).toHaveText('gras')
})

test('slash menu: filter, keyboard, escape, english', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('/')
  const menu = page.getByTestId('slash-menu')
  await expect(menu.getByRole('option')).toHaveCount(14)
  await folio.type('liste')
  await expect(menu.getByRole('option')).toHaveCount(3)
  await folio.press('ArrowDown')
  await expect(menu.getByRole('option', { selected: true })).toContainText('Liste numérotée')
  await folio.press('Escape')
  await expect(menu).toBeHidden()
  await expect(folio.editor).toContainText('/liste')

  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  await page.getByRole('menuitem', { name: 'Langue' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'English' }).click()
  await expect(page.getByRole('button', { name: 'New page', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await folio.editor.waitFor()
  await folio.editor.locator('p').last().click()
  await folio.press('End', 'Enter')
  await folio.type('/toggle')
  await expect(menu.getByRole('option').first()).toContainText('Toggle')
})

test('every block has a unique id, also after split, paste and duplicate', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('un')
  await folio.press('Enter')
  await folio.type('deux')
  await folio.press('Control+d')
  await folio.paste({ 'text/html': '<p>a</p><p>b</p><ul><li>c</li></ul>' })
  await expect(folio.editor).toContainText('c')
  const ids = await page.locator('.folio-doc [data-id], .folio-doc li').evaluateAll(els => els.map(el => el.getAttribute('data-id')))
  expect(ids.every(Boolean)).toBe(true)
  expect(new Set(ids).size).toBe(ids.length)
})

test('format bar: marks, link, color, turn into', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('Bonjour')
  await folio.press('Control+a')
  const bar = page.getByRole('toolbar', { name: 'Mise en forme' })
  await bar.getByRole('button', { name: 'Gras' }).click()
  await bar.getByRole('button', { name: 'Souligné' }).click()
  await expect(folio.editor.locator('strong')).toHaveText('Bonjour')
  await expect(folio.editor.locator('u')).toHaveText('Bonjour')
  await bar.getByRole('button', { name: 'Couleur' }).click()
  await page.getByRole('button', { name: 'Texte : rouge' }).click()
  await page.getByRole('button', { name: 'Fond : rose' }).click()
  await expect(folio.editor.locator('[data-text-color="red"]')).toHaveText('Bonjour')
  await expect(folio.editor.locator('mark[data-highlight="pink"]')).toHaveText('Bonjour')
  await folio.press('Escape')
  await folio.editor.locator('p').first().click()
  await folio.press('Control+a')
  await bar.getByRole('button', { name: 'Lien' }).click()
  await page.getByLabel('Adresse du lien').fill('example.com')
  await page.getByRole('button', { name: 'Appliquer' }).click()
  await expect(folio.editor.locator('a')).toHaveAttribute('href', 'https://example.com')
  await folio.editor.locator('p').first().click()
  await folio.press('End')
  await folio.press('Control+a')
  await bar.getByRole('button', { name: 'Convertir en' }).click()
  await page.getByRole('menuitem', { name: 'Titre 2' }).click()
  await expect(folio.editor.locator('h2')).toHaveText('Bonjour')
})

test('unsafe links are refused', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('piège')
  await folio.press('Control+a')
  await page.getByRole('toolbar', { name: 'Mise en forme' }).getByRole('button', { name: 'Lien' }).click()
  await page.getByLabel('Adresse du lien').fill('javascript:alert(1)')
  await page.getByRole('button', { name: 'Appliquer' }).click()
  await folio.paste({ 'text/html': '<a href="javascript:alert(1)">x</a>' })
  await expect(folio.editor.locator('a[href^="javascript"]')).toHaveCount(0)
})

test('block menu: turn into, duplicate, color, delete, add below', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('premier')
  await folio.press('Enter')
  await folio.type('second')
  const openMenu = async (text: string) => {
    await folio.editor.locator('p, h1', { hasText: text }).first().hover()
    await page.getByTestId('block-handle').click()
  }
  await openMenu('premier')
  await page.getByRole('menuitem', { name: 'Convertir en' }).hover()
  await page.getByRole('menuitem', { name: 'Titre 1' }).click()
  await expect(folio.editor.locator('h1')).toHaveText('premier')

  await openMenu('second')
  await page.getByRole('menuitem', { name: 'Dupliquer' }).click()
  await expect(folio.editor.locator('p', { hasText: 'second' })).toHaveCount(2)

  await openMenu('second')
  await page.getByRole('menuitem', { name: 'Couleur' }).hover()
  await page.getByRole('button', { name: 'Fond : bleu' }).click()
  await expect(folio.editor.locator('[data-block-background="blue"]')).toHaveCount(1)

  await openMenu('second')
  await page.getByRole('menuitem', { name: 'Supprimer' }).click()
  await expect(folio.editor.locator('p', { hasText: 'second' })).toHaveCount(1)

  await folio.editor.locator('h1').hover()
  await page.getByRole('button', { name: 'Ajouter un bloc en dessous' }).click()
  await expect(page.getByTestId('slash-menu')).toBeVisible()
  await folio.press('Enter')
  await folio.type('milieu')
  await expect(folio.editor.locator('> *').nth(1)).toHaveText('milieu')
})

async function drag(page: import('@playwright/test').Page, source: import('@playwright/test').Locator, target: import('@playwright/test').Locator) {
  await source.hover()
  const handle = page.getByTestId('block-handle')
  await expect(handle).toBeVisible()
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + 8, from.y + 12)
  await page.mouse.down()
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 4 })
  await page.mouse.move(to.x + 40, to.y + to.height - 2, { steps: 12 })
  await page.mouse.up()
}

test('drag and drop: top-level blocks and list items', async ({ folio, page }) => {
  await folio.newPage()
  for (const text of ['un', 'deux', 'trois']) { await folio.type(text); await folio.press('Enter') }
  await folio.type('- a')
  await folio.press('Enter')
  await folio.type('b')
  await folio.press('Enter')
  await folio.type('c')
  await drag(page, folio.editor.locator('> p', { hasText: 'un' }).first(), folio.editor.locator('> p', { hasText: 'trois' }))
  await expect(folio.editor.locator('> p', { hasText: /\w/ })).toHaveText(['deux', 'trois', 'un'])
  await drag(page, folio.editor.locator('li', { hasText: 'a' }).locator('p'), folio.editor.locator('li', { hasText: 'c' }))
  await expect(folio.editor.locator('li')).toHaveText(['b', 'c', 'a'])
  await folio.saved()
  await page.reload()
  await expect(folio.editor.locator('li')).toHaveText(['b', 'c', 'a'])
})

test('multi-block selection: keyboard, margin, actions', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('un')
  await folio.press('Enter')
  await folio.type('deux')
  await folio.press('Enter')
  await folio.type('trois')
  await folio.press('Shift+ArrowUp', 'Shift+ArrowUp')
  const bar = page.getByTestId('selection-bar')
  await expect(bar).toContainText('2 blocs')
  await bar.getByRole('button', { name: 'Convertir en' }).click()
  await page.getByRole('menuitem', { name: 'Liste à cocher' }).click()
  await expect(folio.editor.locator('li[data-checked]')).toHaveCount(2)

  const first = (await folio.editor.locator('> *').first().boundingBox())!
  const last = (await folio.editor.locator('li').last().boundingBox())!
  await page.mouse.move(first.x - 120, first.y + 8)
  await page.mouse.down()
  await page.mouse.move(first.x - 120, last.y + 10, { steps: 8 })
  await page.mouse.up()
  await expect(bar).toContainText('2 blocs') // paragraph + list
  await bar.getByRole('button', { name: 'Supprimer la sélection' }).click()
  await expect(folio.editor).toHaveText('')
  await folio.press('Control+z')
  await expect(folio.editor.locator('li[data-checked]')).toHaveCount(2)
})

test('image: upload, caption, reload', async ({ folio, page }) => {
  await folio.newPage()
  await folio.slash('image')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await folio.editor.locator('input[type=file]').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: png })
  const img = folio.editor.locator('img')
  await expect(img).toHaveAttribute('src', /\/api\/t\/.+\/files\/[0-9a-f-]{36}/)
  await folio.editor.locator('figcaption').click()
  await folio.type('Ma légende')
  await folio.saved()
  await page.reload()
  await expect(folio.editor.locator('figcaption')).toHaveText('Ma légende')
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1)
})

test('image: pasted file', async ({ folio, page }) => {
  await folio.newPage()
  await folio.type('avant')
  await folio.editor.focus()
  await page.evaluate(() => {
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], 'p.png', { type: 'image/png' }))
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })
  await expect(folio.editor.locator('img')).toHaveAttribute('src', /\/files\//)
})

test('title and first line work together', async ({ folio, page }) => {
  await folio.newPage('Avant après')
  await folio.title.focus()
  await folio.press('Home')
  for (let i = 0; i < 6; i++) await folio.press('ArrowRight')
  await folio.press('Enter')
  await expect(folio.title).toHaveValue('Avant ')
  await expect(folio.editor.locator('p').first()).toHaveText('après')
  await folio.press('ArrowUp')
  await expect(folio.title).toBeFocused()
  await page.reload()
  await expect(folio.title).toHaveValue('Avant ')
})

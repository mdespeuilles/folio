import type { Locator, Page } from '@playwright/test'
import { expect, type Folio, test } from '../support/fixtures.ts'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}
const row = (page: Page, title: string) => page.locator('nav [data-page-id]', { hasText: title })
const openMenu = async (folio: Folio, target: Locator) => {
  await target.hover()
  await folio.page.getByTestId('block-handle').click()
}
/** Drags the block under `source` by its handle to a point. */
async function dragTo(page: Page, source: Locator, x: number, y: number, hover?: () => Promise<void>) {
  await source.hover()
  // The handle follows the pointer with a short delay.
  await expect.poll(async () => Math.abs(((await page.getByTestId('block-handle').boundingBox())?.y ?? 0) - (await source.boundingBox())!.y)).toBeLessThan(16)
  await expect(page.getByTestId('block-handle')).toBeVisible()
  const handle = (await page.getByTestId('block-handle').boundingBox())!
  await page.mouse.move(handle.x + 8, handle.y + 12)
  await page.mouse.down()
  await page.mouse.move(handle.x + 20, handle.y + 20, { steps: 4 })
  await page.mouse.move(x, y, { steps: 12 })
  await hover?.()
  await page.mouse.up()
}

test('headings fold, per person, and unfold when needed', async ({ folio, page }) => {
  await folio.newPage()
  for (const line of ['# Grand', 'un', '## Petit', 'deux']) { await folio.type(line); await folio.press('Enter') }
  await folio.type('# Autre')
  await folio.press('Enter')
  await folio.type('trois')
  const text = (value: string) => folio.editor.locator('p', { hasText: value })
  const fold = (heading: string) => folio.editor.locator('h1, h2', { hasText: heading }).getByRole('button')
  await fold('Grand').click()
  await expect(text('un')).toBeHidden()
  await expect(folio.editor.locator('h2')).toBeHidden()
  await expect(text('trois')).toBeVisible()
  await expect(fold('Grand')).toHaveAttribute('aria-label', 'Déplier cette section')
  await shot(page, 'fold')
  await folio.saved()

  const id = await folio.editor.locator('p', { hasText: 'deux' }).getAttribute('data-id')
  await page.reload()
  await folio.editor.waitFor()
  await expect(text('un')).toBeHidden()
  // Someone else has no fold of their own: everything shows.
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(text('un')).toBeVisible()

  // A link to a hidden block opens its section.
  await fold('Grand').click()
  await page.goto(`${page.url().split('#')[0]}#${id}`)
  await page.reload()
  await expect(text('deux')).toBeVisible()

  // Writing after a folded heading opens it: nothing is ever written out of sight.
  await fold('Autre').click()
  await expect(text('trois')).toBeHidden()
  await folio.editor.locator('h1', { hasText: 'Autre' }).click()
  await folio.press('End', 'Enter')
  await folio.type('visible')
  await expect(text('visible')).toBeVisible()
  await expect(text('trois')).toBeVisible()
})

test('folding with the cursor inside keeps it out of the hidden text', async ({ folio }) => {
  await folio.newPage()
  await folio.type('# Titre')
  await folio.press('Enter')
  await folio.type('corps')
  await folio.editor.locator('h1').getByRole('button').click()
  await expect(folio.editor.locator('p', { hasText: 'corps' })).toBeHidden()
  await folio.type('!')
  await expect(folio.editor.locator('h1')).toContainText('Titre!')
})

test('quote source: add, sync, edit, convert', async ({ folio, page, context }) => {
  await folio.newPage()
  await folio.slash('citation')
  await folio.type('Bien dit')
  const source = folio.editor.getByLabel('Source de la citation')
  await expect(source).toBeHidden()
  await openMenu(folio, folio.editor.locator('blockquote p'))
  await page.getByRole('menuitem', { name: 'Ajouter une source' }).click()
  await expect(source).toBeFocused()
  await folio.type('Un sage')
  await folio.press('Enter')
  await expect(folio.editor.locator('blockquote')).toHaveAttribute('data-source', 'Un sage')
  await folio.saved()
  await shot(page, 'quote')
  const other = await context.newPage()
  await other.goto(page.url())
  await expect(other.getByLabel('Source de la citation')).toHaveValue('Un sage')
  await other.getByLabel('Source de la citation').fill('Une sage')
  await other.keyboard.press('Enter')
  await expect(source).toHaveValue('Une sage')
  await other.close()
  await page.reload()
  await expect(source).toHaveValue('Une sage')
  await folio.editor.locator('blockquote p').click()
  await folio.press('Control+a')
  await page.getByRole('toolbar', { name: 'Mise en forme' }).getByRole('button', { name: 'Convertir en' }).click()
  await page.getByRole('menuitem', { name: 'Texte' }).click()
  await expect(folio.editor.locator('blockquote')).toHaveCount(0)
  await expect(folio.editor).toContainText('— Une sage')
})

test('move a block to another page: menu, shortcut, selection, list items', async ({ folio, page }) => {
  await folio.newPage('Archive')
  await folio.type('déjà là')
  await folio.saved()
  const archive = page.url()
  await folio.newPage('Notes')
  const notes = page.url()
  for (const text of ['premier', 'deuxième', 'troisième', 'quatrième', '- a']) { await folio.type(text); await folio.press('Enter') }
  await folio.type('b')
  const dialog = page.getByRole('dialog', { name: 'Déplacer les blocs' })
  const choose = async () => {
    await dialog.getByLabel('Filtrer les pages').fill('arch')
    await dialog.getByRole('button', { name: 'Archive' }).click()
    await expect(dialog).toBeHidden()
  }
  await openMenu(folio, folio.editor.locator('> p', { hasText: 'premier' }))
  await page.getByRole('menuitem', { name: 'Déplacer vers…' }).click()
  await expect(dialog.getByRole('button', { name: 'Notes' })).toHaveCount(0)
  await choose()
  await expect(folio.editor).not.toContainText('premier')

  await folio.editor.locator('> p', { hasText: 'deuxième' }).click()
  await folio.press('Control+Shift+p')
  await choose()
  await expect(folio.editor).not.toContainText('deuxième')

  await folio.editor.locator('> p', { hasText: 'troisième' }).click()
  await folio.press('End', 'Shift+ArrowDown', 'Shift+ArrowDown')
  await page.getByTestId('selection-bar').getByRole('button', { name: 'Déplacer' }).click()
  await choose()
  await expect(folio.editor).not.toContainText('quatrième')

  await openMenu(folio, folio.editor.locator('li p', { hasText: 'b' }))
  await page.getByRole('menuitem', { name: 'Déplacer vers…' }).click()
  await choose()
  await expect(folio.editor.locator('li')).toHaveText(['a'])
  await folio.saved()
  await page.goto(archive)
  await folio.editor.waitFor()
  await expect(folio.editor.locator('> p', { hasText: /\S/ })).toHaveText(['déjà là', 'premier', 'deuxième', 'troisième', 'quatrième'])
  await expect(folio.editor.locator('li')).toHaveText(['b'])
  await page.goto(notes)
  await folio.editor.waitFor()
  await expect(folio.editor.locator('li')).toHaveText(['a'])
})

test('a move that cannot reach the other page loses nothing', async ({ folio, page }) => {
  await folio.newPage('Cible')
  await folio.newPage('Origine')
  await folio.type('précieux')
  await folio.saved()
  await page.route('**/collab-token', route => route.fulfill({ status: 404, json: {} }))
  await folio.press('Control+Shift+p')
  await page.getByRole('dialog').getByRole('button', { name: 'Cible' }).click()
  await expect(page.getByText('Le déplacement a échoué').first()).toBeVisible({ timeout: 25_000 })
  await expect(folio.editor).toContainText('précieux')
})

test('drop a block on a page of the sidebar', async ({ folio, page }) => {
  await folio.newPage('Cible')
  await folio.newPage('Origine')
  await folio.type('un')
  await folio.press('Enter')
  await folio.type('deux')
  const target = (await row(page, 'Cible').boundingBox())!
  await dragTo(page, folio.editor.locator('> p', { hasText: 'un' }), target.x + 80, target.y + target.height / 2)
  await expect(page.getByText('Bloc déplacé vers « Cible »').first()).toBeVisible()
  await expect(folio.editor.locator('> p', { hasText: /\S/ })).toHaveText(['deux'])
  // Dropped on its own page: nothing happens.
  const own = (await row(page, 'Origine').boundingBox())!
  await dragTo(page, folio.editor.locator('> p', { hasText: 'deux' }), own.x + 80, own.y + own.height / 2)
  await expect(folio.editor.locator('> p', { hasText: /\S/ })).toHaveText(['deux'])
  await row(page, 'Cible').getByRole('link').click()
  await expect(folio.title).toHaveValue('Cible')
  await expect(folio.editor.locator('> p', { hasText: /\S/ })).toHaveText(['un'])
})

test('drop a block on the right of another one: columns', async ({ folio, page }) => {
  await folio.newPage()
  for (const text of ['un', 'deux', 'trois']) { await folio.type(text); await folio.press('Enter') }
  await folio.type('- a')
  await folio.press('Enter')
  await folio.type('b')
  const block = (text: string) => folio.editor.locator('p', { hasText: text }).first()
  const right = async (text: string) => {
    const box = (await block(text).boundingBox())!
    return [box.x + box.width - 20, box.y + box.height / 2] as const
  }
  const columns = folio.editor.locator('[data-type="column"]')
  await dragTo(page, block('deux'), ...await right('un'), async () => {
    await expect(page.locator('.folio-side-line')).toBeVisible()
    await shot(page, 'side-drop')
  })
  await expect(columns).toHaveText(['un', 'deux'])
  await expect(page.locator('.folio-side-line')).toHaveCount(0)
  await dragTo(page, block('trois'), ...await right('deux'))
  await expect(columns).toHaveText(['un', 'deux', 'trois'])
  await dragTo(page, folio.editor.locator('li p', { hasText: 'b' }), ...await right('un'))
  await expect(columns).toHaveText(['un', 'b', 'deux', 'trois'])
  await expect(columns.nth(1).locator('ul li')).toHaveCount(1)
  await folio.press('Control+z')
  await expect(columns).toHaveText(['un', 'deux', 'trois'])
  // Reordering inside the row.
  await dragTo(page, block('un'), ...await right('trois'))
  await expect(columns).toHaveText(['deux', 'trois', 'un'])
  // Deleting down to one column gives plain blocks back.
  for (const text of ['deux', 'trois']) {
    await openMenu(folio, block(text))
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  await expect(columns).toHaveCount(0)
  await expect(block('un')).toBeVisible()
  await folio.saved()
  const ids = await folio.editor.locator('[data-id]').evaluateAll(els => els.map(el => el.getAttribute('data-id')))
  expect(new Set(ids).size).toBe(ids.length)
})

test('favorites: star, sidebar, rename, trash, reload', async ({ folio, page }) => {
  await folio.newPage('Recette')
  await folio.newPage('Autre')
  await page.getByRole('button', { name: 'Ajouter aux favoris' }).click()
  const list = page.getByRole('list', { name: 'Favoris' })
  await expect(list.getByRole('link')).toHaveText(['Autre'])
  await row(page, 'Recette').hover()
  await row(page, 'Recette').getByRole('button', { name: /Options de/ }).click()
  await page.getByRole('menuitem', { name: 'Ajouter aux favoris' }).click()
  await expect(list.getByRole('link')).toHaveText(['Autre', 'Recette'])
  await shot(page, 'favorites')
  await page.reload()
  await expect(list.getByRole('link')).toHaveText(['Autre', 'Recette'])
  await folio.editor.waitFor()
  await list.getByRole('link', { name: 'Recette' }).click()
  await expect(folio.title).toHaveValue('Recette')
  await folio.title.fill('Checklist')
  await expect(list.getByRole('link')).toHaveText(['Autre', 'Checklist'])
  await page.getByRole('button', { name: 'Retirer des favoris' }).click()
  await expect(list.getByRole('link')).toHaveText(['Autre'])
  await row(page, 'Autre').hover()
  await row(page, 'Autre').getByRole('button', { name: /Options de/ }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await expect(list).toHaveCount(0)
})

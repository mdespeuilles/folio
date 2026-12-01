import { expect, Folio, PASSWORD, test } from '../support/fixtures.ts'
import { twoColorPng } from '../support/png.ts'

const row = (folio: Folio, title: string) => folio.page.locator('[data-page-id]', { hasText: title })

test('a personal team is created at registration; login and logout work', async ({ folio, page }) => {
  await expect(page.getByRole('button', { name: /Espace Maxence/ })).toBeVisible()
  await expect(page.getByText('Votre espace est prêt')).toBeVisible()
  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.waitForURL(/\/login/)
  await page.goto('/')
  await page.waitForURL(/\/login/)
  const email = await folio.register('Claire')
  await page.context().clearCookies()
  await page.goto('/login')
  await page.waitForLoadState('networkidle')
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Mot de passe').fill('mauvais mot de passe')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('alert')).toContainText('E-mail ou mot de passe incorrect.')
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.waitForURL(/\/t\//)
})

test('tree: subpage, rename, icon and color, move, drag and drop', async ({ folio, page }) => {
  await folio.newPage('Alpha')
  await folio.newPage('Beta')
  await row(folio, 'Alpha').hover()
  await page.getByRole('button', { name: 'Nouvelle sous-page dans Alpha' }).click()
  await expect(folio.title).toHaveValue('')
  await folio.title.fill('Enfant')
  await expect(page.getByRole('navigation', { name: 'Fil d\'Ariane' })).toContainText('Alpha')
  await expect(row(folio, 'Enfant')).toBeVisible()

  await row(folio, 'Beta').hover()
  await page.getByRole('button', { name: 'Options de Beta' }).click()
  await page.getByRole('menuitem', { name: 'Renommer' }).click()
  await page.getByRole('textbox', { name: 'Renommer' }).fill('Bêta')
  await folio.press('Enter')
  await expect(row(folio, 'Bêta')).toBeVisible()

  await page.getByRole('button', { name: 'Changer l\'icône de Bêta' }).click()
  await page.getByRole('button', { name: 'rocket' }).click()
  await page.getByRole('button', { name: 'Orange' }).click()
  await folio.press('Escape')
  await expect(row(folio, 'Bêta').locator('[style*="rgb(255, 122, 26)"]')).toBeVisible()

  await row(folio, 'Bêta').hover()
  await page.getByRole('button', { name: 'Options de Bêta' }).click()
  await page.getByRole('menuitem', { name: 'Déplacer vers…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Alpha/ }).first().click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.reload()
  await page.getByRole('button', { name: 'Déplier Alpha' }).or(page.getByRole('button', { name: 'Replier Alpha' })).first().waitFor()
  if (await page.getByRole('button', { name: 'Déplier Alpha' }).isVisible()) await page.getByRole('button', { name: 'Déplier Alpha' }).click()
  const alphaChildren = page.locator('li', { has: page.locator('> [data-page-id]', { hasText: 'Alpha' }) }).locator('> ul > li > [data-page-id]')
  await expect(alphaChildren).toHaveText([/Enfant/, /Bêta/])

  // Drag the last child before the first one.
  const source = (await alphaChildren.nth(1).boundingBox())!
  const target = (await alphaChildren.nth(0).boundingBox())!
  await page.mouse.move(source.x + 100, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x + 100, target.y + 20, { steps: 5 })
  await page.mouse.move(target.x + 100, target.y + 3, { steps: 5 })
  await page.mouse.up()
  await expect(alphaChildren).toHaveText([/Bêta/, /Enfant/])
})

test('trash: undo, restore, purge', async ({ folio, page }) => {
  await folio.newPage('Jetable')
  await folio.type('contenu à retrouver')
  await folio.saved()
  const url = page.url()
  await page.getByRole('button', { name: 'Plus d\'options' }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await expect(row(folio, 'Jetable')).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(row(folio, 'Jetable')).toBeVisible()
  await expect(folio.editor).toContainText('contenu à retrouver')

  await page.getByRole('button', { name: 'Plus d\'options' }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await expect(row(folio, 'Jetable')).toHaveCount(0)
  await page.goto(url)
  await expect(page.getByText('Elle est en lecture seule.')).toBeVisible()
  await expect(folio.editor).toHaveAttribute('contenteditable', 'false')

  await page.getByRole('button', { name: 'Corbeille' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer définitivement ?' }).click()
  await expect(page.getByText('La corbeille est vide.')).toBeVisible()
  await page.goto(url)
  await expect(page.getByText('Page introuvable')).toBeVisible()
})

test('teams: create, switch, and nothing crosses over', async ({ folio, page, browser }) => {
  await folio.newPage('Page perso')
  const personal = page.url()
  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  await page.getByRole('menuitem', { name: 'Créer une équipe' }).click()
  await page.getByLabel('Nom de l\'équipe').fill('Agence')
  await page.getByRole('button', { name: 'Créer', exact: true }).click()
  await expect(page.getByRole('button', { name: /équipe actuelle : Agence/ })).toBeVisible()
  await expect(page.getByText('Votre espace est prêt')).toBeVisible()
  await expect(row(folio, 'Page perso')).toHaveCount(0)
  await folio.newPage('Page agence')
  await page.goto('/')
  await expect(page.getByRole('button', { name: /équipe actuelle : Agence/ })).toBeVisible()

  // A page of one team through the URL of the other.
  const agency = new URL(page.url()).pathname.split('/')[2]
  await page.goto(`/t/${agency}/p/${personal.split('/').pop()}`)
  await expect(page.getByText('Page introuvable')).toBeVisible()

  const stranger = new Folio(await (await browser.newContext({ locale: 'fr-FR' })).newPage())
  await stranger.page.goto('about:blank')
  await stranger.page.context().addCookies([])
  await stranger.register('Intrus')
  await stranger.page.goto(personal)
  await expect(stranger.page.getByText('Page introuvable')).toBeVisible()
  await stranger.page.context().close()
})

test('page: full width, kept after a reload', async ({ folio, page }) => {
  await folio.newPage()
  const article = page.locator('article')
  const before = (await article.boundingBox())!.width
  const toggle = async () => {
    await page.getByRole('button', { name: "Plus d'options", exact: true }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Pleine largeur' }).click()
  }
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && r.ok())
  await toggle()
  await saved
  await expect.poll(async () => (await article.boundingBox())!.width).toBeGreaterThan(before + 100)
  await page.reload()
  await folio.editor.waitFor()
  expect((await article.boundingBox())!.width).toBeGreaterThan(before + 100)
  await toggle()
  await expect.poll(async () => (await article.boundingBox())!.width).toBe(before)
})

test('page cover: add, reposition, change, remove', async ({ folio, page }) => {
  await folio.newPage()
  const cover = page.getByTestId('page-cover')
  const image = cover.locator('img')
  const pick = async (width: number, height: number) => {
    const saved = page.waitForResponse(r => r.url().endsWith('/cover') && r.ok())
    const chooser = page.waitForEvent('filechooser')
    await (await cover.count() ? cover.getByRole('button', { name: 'Changer' }) : page.getByRole('button', { name: 'Ajouter une couverture' })).click()
    await (await chooser).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: twoColorPng(width, height) })
    await saved
  }
  await pick(800, 1600)
  await expect(image).toHaveAttribute('src', /\/files\//)
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBe(1600)
  await cover.hover()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/cover.png` })

  await cover.getByRole('button', { name: 'Repositionner' }).click()
  const box = (await cover.boundingBox())!
  await page.mouse.move(box.x + 300, box.y + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + 300, box.y + 160, { steps: 5 })
  await page.mouse.up()
  await folio.press('ArrowUp')
  const saved = page.waitForResponse(r => r.request().method() === 'PATCH' && r.ok())
  await cover.getByRole('button', { name: 'Appliquer' }).click()
  await saved
  const position = await image.evaluate(el => el.style.objectPosition)
  expect(Number(/ (\d+)%/.exec(position)![1])).toBeLessThan(45)
  await page.reload()
  await folio.editor.waitFor()
  await expect.poll(() => image.evaluate(el => el.style.objectPosition)).toBe(position)

  await cover.hover()
  await pick(1200, 400)
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1200)
  await cover.hover()
  await cover.getByRole('button', { name: 'Retirer' }).click()
  await expect(cover).toHaveCount(0)
  await page.reload()
  await folio.editor.waitFor()
  await expect(cover).toHaveCount(0)
})

import { expect, test } from '../support/fixtures.ts'
import { twoColorPng } from '../support/png.ts'

const shot = async (page: import('@playwright/test').Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
}

test('callout: color fills the box, icon can be chosen and reset', async ({ folio, page }) => {
  await folio.newPage()
  await folio.slash('encadre')
  await folio.type('Bonjour')
  const callout = folio.editor.locator('.folio-callout')
  for (const label of ['Fond : violet', 'Texte : rouge']) {
    await callout.locator('p').hover()
    await page.getByTestId('block-handle').click()
    await page.getByRole('menuitem', { name: 'Couleur' }).hover()
    await page.getByRole('button', { name: label }).click()
  }
  await expect(callout).toHaveCSS('background-color', 'rgb(241, 224, 255)')
  await expect(callout).toHaveCSS('color', 'rgb(200, 16, 46)')
  await expect(callout.locator('p')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

  await page.getByRole('button', { name: /Changer le type ou l'icône/ }).click()
  await page.getByRole('button', { name: 'rocket', exact: true }).click()
  await page.getByRole('button', { name: 'Astuce' }).click()
  await shot(page, 'callout')
  await folio.press('Escape')
  await expect(callout.locator('.i-lucide\\:rocket')).toBeVisible()
  await folio.saved()
  await page.reload()
  await expect(callout.locator('.i-lucide\\:rocket')).toBeVisible()
  await expect(callout).toHaveAttribute('data-variant', 'tip')
  await expect(callout).toHaveCSS('background-color', 'rgb(241, 224, 255)')
  await page.getByRole('button', { name: /Changer le type ou l'icône/ }).click()
  await page.getByRole('button', { name: 'Icône par défaut' }).click()
  await expect(callout.locator('.i-lucide\\:lightbulb')).toBeVisible()
})

test('equation: pasted delimiters are accepted', async ({ folio, page }) => {
  await folio.newPage()
  await folio.slash('equation')
  await page.getByLabel('Source LaTeX').fill('\\[ E = mc^2 \\]')
  await expect(folio.editor.locator('.katex-display')).toBeVisible()
  await shot(page, 'equation')
  await page.getByRole('button', { name: 'Terminé' }).click()
  await expect(folio.editor.locator('.katex-error')).toHaveCount(0)
  await folio.editor.getByRole('button', { name: "Modifier l'équation" }).click()
  await expect(page.getByLabel('Source LaTeX')).toHaveValue('E = mc^2')
})

test('image: resize, crop, reset', async ({ folio, page }) => {
  await folio.newPage()
  await folio.slash('image')
  await folio.editor.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: twoColorPng(600, 300) })
  const frame = folio.editor.locator('.folio-image-frame')
  await expect(frame.getByRole('slider').first()).toBeAttached()
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(600)
  const dragBy = async (target: import('@playwright/test').Locator, dx: number, dy = 0) => {
    const box = (await target.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 })
    await page.mouse.up()
  }
  await frame.hover()
  await shot(page, 'image-tools')
  await dragBy(frame.getByRole('slider', { name: 'Redimensionner par la droite' }), -100)
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(400)
  await frame.getByRole('slider', { name: 'Redimensionner par la gauche' }).press('ArrowLeft')
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(380)

  await frame.hover()
  await page.getByRole('button', { name: 'Rogner' }).click()
  await dragBy(page.locator('[data-crop-handle="w"]'), 190)
  await shot(page, 'crop')
  await page.getByRole('button', { name: 'Appliquer' }).click()
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(190)
  expect(Math.round((await frame.boundingBox())!.height)).toBe(190)
  await folio.saved()
  await page.reload()
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(190)
  await expect.poll(() => frame.locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(600)
  // Only the blue half is visible: the image starts one frame width to the left.
  const [box, img] = [(await frame.boundingBox())!, (await frame.locator('img').boundingBox())!]
  expect(Math.round(box.x - img.x)).toBe(190)
  await shot(page, 'cropped')

  await frame.hover()
  await page.getByRole('button', { name: 'Rogner' }).click()
  await folio.press('Escape')
  await expect(frame).toBeVisible()
  await frame.hover()
  await page.getByRole('button', { name: "Rétablir l'image d'origine" }).click()
  await expect.poll(async () => Math.round((await frame.boundingBox())!.width)).toBe(600)
})

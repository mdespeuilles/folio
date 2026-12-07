import { expect, test } from '../support/fixtures.ts'

// The test stack answers with a fake Anthropic API: see tests/support/fake-anthropic.ts.

test('AI block: nothing reaches the page before « Accepter »', async ({ folio, page }) => {
  await folio.newPage('Réunion')
  await folio.type('Ordre du jour')
  await folio.press('Enter')
  await folio.slash('ia')
  const panel = page.getByRole('dialog', { name: 'Assistant IA' })
  await expect(panel).toBeVisible()
  await page.keyboard.type('un plan de réunion')
  await page.keyboard.press('Enter')
  const preview = panel.getByRole('region', { name: 'Texte proposé par l\'IA' })
  await expect(preview).toContainText('Texte écrit pour : un plan de réunion.')
  await expect(preview.getByRole('heading', { name: 'Proposition de l\'IA' })).toBeVisible()
  // Still only the person's text in the page.
  await expect(folio.editor).toHaveText('Ordre du jour')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ai-block.png` })

  await panel.getByRole('button', { name: 'Accepter' }).click()
  await expect(panel).toBeHidden()
  expect(await folio.blocks()).toEqual(['p', 'h2', 'p'])
  await expect(folio.editor.locator(':scope > *')).toHaveText(['Ordre du jour', 'Proposition de l\'IA', 'Texte écrit pour : un plan de réunion.'])
  await folio.saved()
  await page.reload()
  await expect(folio.editor.locator('h2')).toHaveText('Proposition de l\'IA')

  // The page as it was before is in the history.
  await page.getByRole('button', { name: 'Plus d\'options' }).click()
  await page.getByRole('menuitem', { name: 'Historique des versions' }).click()
  const versions = page.getByRole('dialog', { name: 'Historique des versions' }).getByRole('list', { name: 'Versions' })
  await expect(versions.getByRole('button', { name: /Avant une modification/ })).toBeVisible()
})

test('AI block: cancel, retry, insert below, and Space on an empty line', async ({ folio, page }) => {
  await folio.newPage('Brouillon')
  await folio.type('Garder cette ligne')
  await folio.press('Enter')
  await folio.press(' ')
  const panel = page.getByRole('dialog', { name: 'Assistant IA' })
  await expect(panel).toBeVisible()
  await page.keyboard.type('une idée')
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('button', { name: 'Réessayer' })).toBeVisible()
  await panel.getByRole('button', { name: 'Annuler' }).click()
  await expect(panel).toBeHidden()
  await expect(folio.editor).toHaveText('Garder cette ligne')

  // A space typed in a line that has text stays a space.
  await folio.editor.locator('p').first().click()
  await folio.press('End')
  await folio.type(' !')
  await expect(folio.editor.locator('p').first()).toHaveText('Garder cette ligne !')
  await expect(panel).toBeHidden()

  await folio.editor.locator('p').nth(1).click()
  await folio.slash('ia')
  await page.keyboard.type('une autre idée')
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('button', { name: 'Réessayer' })).toBeVisible()
  await panel.getByRole('button', { name: 'Réessayer' }).click()
  await expect(panel.getByRole('region')).toContainText('une autre idée')
  await panel.getByRole('button', { name: 'Insérer en dessous' }).click()
  await expect(folio.editor.locator(':scope > *')).toHaveText(['Garder cette ligne !', '', 'Proposition de l\'IA', 'Texte écrit pour : une autre idée.'])
  expect(await folio.blocks()).toEqual(['p', 'p', 'h2', 'p'])
})

test('AI on a selection: an action replaces the text, Escape closes', async ({ folio, page }) => {
  await folio.newPage('Texte')
  await folio.type('Avant. Phrase à revoir.')
  await page.keyboard.down('Shift')
  for (let i = 0; i < 'Phrase à revoir.'.length; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.up('Shift')
  const bar = page.getByRole('toolbar', { name: 'Mise en forme' })
  await bar.getByRole('button', { name: 'Demander à l\'IA' }).click()
  const panel = page.getByRole('dialog', { name: 'Assistant IA' })
  await expect(folio.editor.locator('.ai-target')).toHaveText('Phrase à revoir.')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  await expect(folio.editor.locator('.ai-target')).toHaveCount(0)
  await bar.getByRole('button', { name: 'Demander à l\'IA' }).click()
  await panel.getByRole('button', { name: 'Corriger l\'orthographe' }).click()
  await expect(panel.getByRole('region')).toHaveText('Phrase corrigée.')
  await panel.getByRole('button', { name: 'Accepter' }).click()
  // One paragraph replaces the selection inside its line.
  await expect(folio.editor).toHaveText('Avant. Phrase corrigée.')
  expect(await folio.blocks()).toEqual(['p'])
})

test('AI panel: opening it keeps the scroll, and it stays in view while scrolling', async ({ folio, page }) => {
  await folio.newPage('Longue page')
  for (let line = 1; line <= 40; line++) {
    await folio.type(`Ligne ${line}`)
    await folio.press('Enter')
  }
  const main = page.locator('#main')
  const scrollTop = () => main.evaluate(element => element.scrollTop)
  const before = await scrollTop()
  expect(before).toBeGreaterThan(200)

  await folio.slash('ia')
  const panel = page.getByRole('dialog', { name: 'Assistant IA' })
  await expect(panel).toBeInViewport()
  expect(Math.abs(await scrollTop() - before)).toBeLessThan(80)
  await page.keyboard.type('une conclusion')
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('button', { name: 'Accepter' })).toBeVisible()

  // The line it writes to scrolls away: the panel stays on screen.
  await main.evaluate((element) => { element.scrollTop = 0 })
  await expect(panel).toBeInViewport({ ratio: 1 })
  await expect(panel.getByRole('button', { name: 'Accepter' })).toBeInViewport()
  await panel.getByRole('button', { name: 'Accepter' }).click()
  await expect(folio.editor.locator('h2')).toHaveText('Proposition de l\'IA')
})

test('assistant: answers about the pages of the team, with its sources', async ({ folio, page }) => {
  await folio.newPage('Chaudière')
  await folio.type('Contrat chaudière : révision annuelle en octobre.')
  await folio.saved()
  await folio.newPage('Notes du jour')
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Assistant' }).click()
  const panel = page.getByRole('complementary', { name: 'Assistant' })
  const input = panel.getByRole('textbox', { name: 'Posez une question sur les pages de l\'équipe…' })
  await expect(input).toBeFocused()
  // The open page is read first; switched off, only the pages found remain.
  await panel.getByText('Tenir compte de la page ouverte : Notes du jour').click()
  // By meaning (word hashes on the test stack): the page has two of the three words. Its passages take a moment.
  await expect(async () => {
    const clear = panel.getByRole('button', { name: 'Nouvelle conversation' })
    if (await clear.isEnabled()) await clear.click()
    await input.fill('révision chaudière printemps')
    await input.press('Enter')
    await expect(panel.getByTestId('assistant-answer').last()).toContainText('D\'après la page trouvée', { timeout: 3000 })
  }).toPass({ timeout: 20_000 })
  const answer = panel.getByTestId('assistant-answer').last()
  // [1] became a link to the page it cites, listed under the answer.
  await expect(answer.getByRole('link', { name: 'Chaudière' })).toHaveCount(2)
  await expect(answer).toContainText('Sources')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/assistant.png` })
  await answer.getByRole('link', { name: 'Chaudière' }).first().click()
  await expect(folio.title).toHaveValue('Chaudière')
  // The conversation stays, and the panel too; Ctrl J closes it.
  await expect(panel.getByTestId('assistant-question')).toContainText(['révision chaudière printemps'])
  await folio.press('Control+j')
  await expect(panel).toBeHidden()
})

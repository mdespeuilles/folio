import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { expect, test } from '../support/fixtures.ts'
import { twoColorPng } from '../support/png.ts'

test('MCP: create a token, work from a program while the page is open, revoke', async ({ folio, page }) => {
  await folio.newPage('Partagée avec Claude')
  await folio.type('écrit à la main')
  await folio.saved()
  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  await page.getByRole('menuitem', { name: 'Accès MCP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Accès MCP' })
  await expect(dialog).toContainText('Aucun jeton.')
  await dialog.getByLabel('Nom du jeton').fill('Claude')
  await dialog.getByLabel('Autoriser l\'écriture').click()
  await dialog.getByRole('button', { name: 'Créer un jeton' }).click()
  const token = await dialog.getByLabel('Jeton', { exact: true }).inputValue()
  expect(token).toMatch(/^folio_[\w-]{43}$/)
  await expect(dialog).toContainText('claude mcp add --transport http folio http://localhost:3200/mcp')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tokens.png` })
  await folio.press('Escape')

  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:3200/mcp'), { requestInit: { headers: { authorization: `Bearer ${token}` } } }))
  const call = async (name: string, args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0]!.text)
  const id = page.url().split('/').pop()!
  expect((await call('get_page', { page_id: id })).markdown).toContain('écrit à la main')
  await call('insert_blocks', { page_id: id, markdown: '## Écrit par Claude\n\n- un\n- deux' })
  await expect(folio.editor.locator('h2')).toHaveText('Écrit par Claude')
  await expect(folio.editor.locator('li')).toHaveText(['un', 'deux'])
  await folio.editor.locator('> p', { hasText: 'écrit à la main' }).click()
  await folio.press('End')
  await folio.type(' et complété')
  await call('update_page', { page_id: id, title: 'Renommée par Claude' })
  await expect(folio.title).toHaveValue('Renommée par Claude')
  await expect(folio.editor.locator('> p').first()).toHaveText('écrit à la main et complété')
  // Ctrl+Z only takes back what was typed here.
  await folio.press('Control+z')
  await expect(folio.editor.locator('h2')).toHaveText('Écrit par Claude')

  // A database open in the page follows too.
  await folio.editor.locator('> p', { hasText: 'écrit' }).click()
  await folio.press('End', 'Enter')
  await folio.slash('base')
  await expect(folio.editor.getByRole('grid')).toBeVisible()
  const { databases } = await call('list_databases', {})
  await call('upsert_rows', { database_id: databases[0].id, rows: [{ values: { Nom: 'Ligne de Claude', Statut: 'À faire' } }] })
  await expect(folio.editor.locator('td[role="gridcell"]').first()).toHaveText('Ligne de Claude')

  // A database made by the program shows up in the open page, and follows its changes.
  const made = await call('create_database', { page_id: id, title: 'Base de Claude', position: 'start', fields: [{ name: 'Sujet', type: 'text' }] })
  const block = folio.editor.locator('> *').first()
  await expect(block.getByRole('grid')).toBeVisible()
  await call('update_database', { database_id: made.id, add_fields: [{ name: 'Priorité', type: 'select', options: ['Haute'] }] })
  await expect(block.getByRole('grid')).toContainText('Priorité')

  // An image added by the program is displayed in the open page.
  const image = await call('add_file', { page_id: id, data: twoColorPng(40, 20).toString('base64'), filename: 'couleurs.png', caption: 'Ajoutée par Claude', position: 'start' })
  expect(image.kind).toBe('image')
  const shown = folio.editor.locator('figure img, [data-type="image"] img').first()
  await expect(shown).toBeVisible()
  await expect.poll(() => shown.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(40)
  await expect(folio.editor).toContainText('Ajoutée par Claude')

  // Ctrl K finds the row, and opens it.
  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: /^Rechercher/ }).click()
  await page.getByRole('dialog', { name: 'Rechercher' }).getByRole('combobox').fill('ligne claude')
  await page.getByRole('option', { name: /Ligne de Claude/ }).click()
  await page.waitForURL(/\/d\/.*row=/)
  await expect(page.getByRole('dialog', { name: 'Enregistrement' }).getByLabel('Nom', { exact: true })).toHaveValue('Ligne de Claude')
  await folio.press('Escape')

  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  await page.getByRole('menuitem', { name: 'Accès MCP' }).click()
  await expect(dialog.getByRole('listitem')).toContainText('lecture et écriture · Maxence')
  await expect(dialog.getByRole('listitem')).toContainText('Utilisé le')
  await expect(dialog).not.toContainText(token)
  await dialog.getByRole('button', { name: 'Révoquer Claude' }).click()
  await page.getByRole('button', { name: 'Révoquer', exact: true }).last().click()
  await expect(dialog).toContainText('Aucun jeton.')
  await expect(client.callTool({ name: 'list_databases', arguments: {} })).rejects.toThrow()
  await client.close()
})

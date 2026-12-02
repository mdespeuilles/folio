import { expect, test } from '../support/fixtures.ts'

test('history: a program rewrites the page, it comes back as it was', async ({ folio, page }) => {
  await folio.newPage('Notes')
  await folio.type('écrit à la main')
  await folio.saved()
  const team = page.url().split('/t/')[1]!.split('/')[0]
  const id = page.url().split('/').pop()!
  const { token } = await (await page.request.post(`/api/t/${team}/tokens`, { data: { name: 'Claude', write: true } })).json()
  const mcp = await page.request.post('/mcp', {
    headers: { 'authorization': `Bearer ${token}`, 'accept': 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'update_page', arguments: { page_id: id, markdown: 'Tout remplacé par un programme' } } },
  })
  expect(mcp.ok()).toBe(true)
  await expect(folio.editor).toHaveText('Tout remplacé par un programme')

  await page.getByRole('button', { name: 'Plus d\'options' }).click()
  await page.getByRole('menuitem', { name: 'Historique des versions' }).click()
  const dialog = page.getByRole('dialog', { name: 'Historique des versions' })
  const versions = dialog.getByRole('list', { name: 'Versions' })
  await expect(versions.getByRole('button')).toHaveCount(2)
  await expect(versions.getByRole('button').first()).toContainText('Maxence via MCP')
  await versions.getByRole('button', { name: /Avant une modification/ }).click()
  const preview = dialog.getByRole('region', { name: 'Aperçu de la version' })
  await expect(preview).toContainText('écrit à la main')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/history.png` })
  await dialog.getByRole('button', { name: 'Restaurer cette version' }).click()
  await page.getByRole('dialog', { name: /Restaurer la version/ }).getByRole('button', { name: 'Restaurer cette version' }).click()
  await expect(page.getByText('Version restaurée')).toBeVisible()
  await expect(folio.editor).toHaveText('écrit à la main')
  await folio.saved()
  await page.reload()
  await expect(folio.editor).toHaveText('écrit à la main')

  // The rewrite is still there, and so is the restore.
  await page.getByRole('button', { name: 'Plus d\'options' }).click()
  await page.getByRole('menuitem', { name: 'Historique des versions' }).click()
  await expect(versions.getByRole('button').first()).toContainText('Version restaurée')
  await expect(versions.getByRole('button')).toHaveCount(3)
})

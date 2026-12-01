import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { expect, PASSWORD, test } from '../support/fixtures.ts'

const MCP = new URL('http://localhost:3200/mcp')

/** A program that only knows the address of the MCP: the official client does everything else. */
async function program() {
  const answers: URL[] = []
  const server = createServer((request, response) => {
    answers.push(new URL(request.url!, 'http://localhost'))
    response.end('<h1>Retour au programme</h1>')
  })
  await new Promise<void>(resolve => server.listen(0, 'localhost', resolve))
  const redirectUrl = `http://localhost:${(server.address() as AddressInfo).port}/callback`
  const saved: { client?: OAuthClientInformationFull, tokens?: OAuthTokens, verifier?: string, url?: URL } = {}
  const provider: OAuthClientProvider = {
    redirectUrl,
    clientMetadata: { client_name: 'Claude', redirect_uris: [redirectUrl], token_endpoint_auth_method: 'none' },
    state: () => 'état 1',
    clientInformation: () => saved.client,
    saveClientInformation: (client) => { saved.client = client as OAuthClientInformationFull },
    tokens: () => saved.tokens,
    saveTokens: (tokens) => { saved.tokens = tokens },
    redirectToAuthorization: (url) => { saved.url = url },
    saveCodeVerifier: (verifier) => { saved.verifier = verifier },
    codeVerifier: () => saved.verifier!,
  }
  const connect = async () => {
    const client = new Client({ name: 'Claude', version: '1' })
    const transport = new StreamableHTTPClientTransport(MCP, { authProvider: provider })
    return { client, transport, error: await client.connect(transport).then(() => null, (error: unknown) => error) }
  }
  return { answers, saved, connect, close: () => new Promise(resolve => server.close(resolve)) }
}

test('OAuth: from the address alone, sign in, choose, work, disconnect', async ({ folio, page, browser }) => {
  await folio.newPage('Ouverte')
  const url = page.url()
  const claude = await program()
  const first = await claude.connect()
  expect(first.error).toBeInstanceOf(UnauthorizedError)

  // In a browser that is not signed in: the request survives the sign-in.
  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  const email = (await page.getByRole('menu').getByText('@example.test').textContent())!
  await folio.press('Escape')
  const context = await browser.newContext({ locale: 'fr-FR' })
  const screen = await context.newPage()
  await screen.goto(claude.saved.url!.href)
  await screen.waitForURL(/\/login/)
  await screen.waitForLoadState('networkidle')
  await screen.getByLabel('E-mail').fill(email)
  await screen.getByLabel('Mot de passe').fill(PASSWORD)
  await screen.getByRole('button', { name: 'Se connecter' }).click()
  await expect(screen.getByRole('heading', { name: 'Claude demande l\'accès à Folio' })).toBeVisible()
  await expect(screen.getByText(email)).toBeVisible()
  await expect(screen.getByText('Le programme se trouve sur cet ordinateur.')).toBeVisible()
  await expect(screen.getByRole('radio', { name: 'Lecture seule' })).toBeChecked()
  if (process.env.SHOTS) await screen.screenshot({ path: `${process.env.SHOTS}/consent.png` })
  await screen.getByRole('radio', { name: 'Lecture et écriture' }).click()
  await screen.getByRole('button', { name: 'Autoriser' }).click()
  await expect(screen.getByRole('heading', { name: 'Retour au programme' })).toBeVisible()
  await context.close()
  const answer = claude.answers.find(item => item.searchParams.has('code'))!
  expect(answer.searchParams.get('state')).toBe('état 1')
  await first.transport.finishAuth(answer.searchParams.get('code')!)

  const { client, error } = await claude.connect()
  expect(error).toBeNull()
  expect((await client.listTools()).tools).toHaveLength(16)
  await client.callTool({ name: 'insert_blocks', arguments: { page_id: url.split('/').pop()!, markdown: '## Écrit par OAuth' } })
  await expect(folio.editor.locator('h2')).toHaveText('Écrit par OAuth')

  // The access token is gone: the client renews it by itself.
  claude.saved.tokens = { ...claude.saved.tokens!, access_token: 'foa_gone' }
  expect((await client.listTools()).tools).toHaveLength(16)
  expect(claude.saved.tokens.access_token).not.toBe('foa_gone')

  await page.getByRole('button', { name: /Changer d'équipe/ }).click()
  await page.getByRole('menuitem', { name: 'Accès MCP' }).click()
  const dialog = page.getByRole('dialog', { name: 'Accès MCP' })
  const list = dialog.getByRole('list', { name: 'Connexions' })
  await expect(list.getByRole('listitem')).toContainText('localhost · lecture et écriture · Maxence')
  await expect(list.getByRole('listitem')).toContainText('Utilisé le')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/connections.png` })
  await dialog.getByRole('button', { name: 'Déconnecter Claude' }).click()
  await page.getByRole('button', { name: 'Déconnecter', exact: true }).last().click()
  await expect(dialog).toContainText('Aucune connexion.')
  await expect(client.listTools()).rejects.toThrow()
  await claude.close()
})

test('OAuth: refused by the person, or not valid', async ({ folio, page }) => {
  void folio
  const claude = await program()
  await claude.connect()
  await page.goto(claude.saved.url!.href)
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Refuser' }).click()
  await expect(page.getByRole('heading', { name: 'Retour au programme' })).toBeVisible()
  expect(claude.answers.find(item => item.pathname === '/callback')!.searchParams.get('error')).toBe('access_denied')

  const wrong = new URL(claude.saved.url!)
  wrong.searchParams.set('redirect_uri', 'https://evil.test/cb')
  await page.goto(wrong.href)
  await expect(page.getByRole('heading', { name: 'Connexion impossible' })).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('n\'est pas valide')
  await claude.close()
})

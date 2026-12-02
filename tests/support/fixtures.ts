import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { type Stack, startStack } from './stack.ts'

export const PASSWORD = 'correct horse battery'

const MAC_KEYS: Record<string, string> = { End: 'Meta+ArrowRight', Home: 'Meta+ArrowLeft' }
/** The same gesture on a Mac: Cmd for Ctrl, and Cmd with an arrow to reach the end of a line. */
const nativeKey = (key: string) => (process.platform === 'darwin' ? MAC_KEYS[key] ?? key.replace(/^Control\+/, 'Meta+') : key)

export class Folio {
  page: Page
  constructor(page: Page) { this.page = page }

  async register(name = 'Maxence') {
    const email = `${name}-${crypto.randomUUID()}@example.test`
    await this.page.goto('/register')
    await this.page.waitForLoadState('networkidle')
    await this.page.getByLabel('Nom').fill(name)
    await this.page.getByLabel('E-mail').fill(email)
    await this.page.getByLabel('Mot de passe').fill(PASSWORD)
    await this.page.getByRole('button', { name: 'Créer un compte' }).click()
    await this.page.waitForURL(/\/t\//)
    return email
  }

  async newPage(title = 'Ma page') {
    await this.page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('button', { name: 'Nouvelle page', exact: true }).click()
    await this.page.waitForURL(/\/p\//)
    await expect(this.title).toHaveValue('')
    await this.editor.waitFor()
    await this.title.fill(title)
    await this.title.press('Enter')
    await this.saved()
  }

  get title() { return this.page.getByLabel('Titre de la page') }
  get editor(): Locator { return this.page.locator('.folio-doc.ProseMirror') }
  get status() { return this.page.getByTestId('sync-status') }
  async saved() { await expect(this.status).toHaveAttribute('data-status', 'saved') }
  async type(text: string) { await this.page.keyboard.type(text) }
  /** Keys are written as on Linux: see `nativeKey`. */
  async press(...keys: string[]) { for (const key of keys) await this.page.keyboard.press(nativeKey(key)) }

  /** Types "/query" and validates the first entry. */
  async slash(query: string) {
    await this.type(`/${query}`)
    await expect(this.page.getByTestId('slash-menu')).toBeVisible()
    await this.press('Enter')
    await expect(this.page.getByTestId('slash-menu')).toBeHidden()
  }

  /** Dispatches a real paste event with the given clipboard flavours. */
  async paste(data: Record<string, string>) {
    await this.editor.focus()
    await this.page.evaluate((flavours) => {
      const transfer = new DataTransfer()
      for (const [type, value] of Object.entries(flavours)) transfer.setData(type, value)
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
    }, data)
  }

  /** Names of the top-level blocks. */
  blocks() {
    return this.editor.evaluate(el => [...el.children].map((child) => {
      const tag = child.tagName.toLowerCase()
      return child.classList.contains('folio-callout') || child.firstElementChild?.classList.contains('folio-callout')
        ? 'callout'
        : child.querySelector(':scope > .folio-code') || child.classList.contains('folio-code')
          ? 'code'
          : child.matches('.folio-image') || child.querySelector(':scope > .folio-image')
            ? 'image'
            : child.getAttribute('data-type') ?? tag
    }))
  }
}

export const test = base.extend<{ folio: Folio }, { stack: Stack }>({
  stack: [async ({}, use) => { // eslint-disable-line no-empty-pattern
    const stack = await startStack('e2e', 3200)
    await use(stack)
    await stack.stop()
  }, { scope: 'worker', auto: true }],
  folio: async ({ page, stack }, use) => {
    void stack
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const folio = new Folio(page)
    await folio.register()
    await use(folio)
    expect(errors).toEqual([])
  },
})
export { expect }

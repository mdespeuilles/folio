import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  // One shared stack; the collab restart tests need it for themselves.
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3200', trace: 'retain-on-failure', locale: 'fr-FR', permissions: ['clipboard-read', 'clipboard-write'] },
  projects: [{
    name: 'chromium',
    // The real browser, not the Windows one this device claims to be: shortcuts follow the system.
    use: { ...devices['Desktop Chrome'], userAgent: undefined, viewport: { width: 1280, height: 900 } },
  }],
})

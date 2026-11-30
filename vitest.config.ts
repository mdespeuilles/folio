import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    testTimeout: 20_000,
    hookTimeout: 60_000,
    projects: [
      { extends: true, test: { name: 'unit', include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'] } },
      { extends: true, test: { name: 'isolation', include: ['tests/isolation/**/*.test.ts'], globalSetup: ['tests/support/vitest-setup.ts'] } },
    ],
  },
})

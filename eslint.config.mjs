import { createConfigForNuxt } from '@nuxt/eslint-config/flat'

export default createConfigForNuxt({
  features: { tooling: true, stylistic: false },
  dirs: { src: ['apps/web/app'], root: ['apps/web'] },
})
  .append({ ignores: ['**/.nuxt/**', '**/.output/**', '**/dist/**', '**/migrations/**', 'test-results/**', 'playwright-report/**'] })
  .append({
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/html-self-closing': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/first-attribute-linebreak': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'import/no-unresolved': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // No hard-coded text in templates: everything goes through i18n.
      'vue/no-bare-strings-in-template': ['error', { allowlist: ['›', '/', 'A', '#main'] }],
    },
  })
  .append({
    // Business data is only reachable through @folio/db's team scope.
    files: ['apps/**/*.{ts,vue}', 'packages/{editor,storage}/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{ name: 'pg', message: 'Use @folio/db (withTeam).' }],
        patterns: [
          { group: ['drizzle-orm', 'drizzle-orm/*'], message: 'Raw queries are forbidden outside packages/db: use withTeam.' },
          { group: ['@folio/db/*', '!@folio/db/collab-token', '!@folio/db/model', '**/packages/db/src/*'], message: 'Only @folio/db, @folio/db/collab-token and @folio/db/model are public.' },
          { group: ['@tiptap-pro/*'], message: 'Forbidden license.' },
        ],
      }],
    },
  })
  .append({ files: ['tests/**', 'packages/*/test/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } })

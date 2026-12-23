import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/web/src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'packages/locales/index.ts', 'apps/web/src/engine/**/*.ts', 'apps/web/src/data/**/*.ts'],
      exclude: ['**/*.test.ts', '**/types.ts'],
      thresholds: { statements: 90, branches: 85, functions: 90, lines: 90 },
      reporter: ['text', 'html'],
    },
  },
})

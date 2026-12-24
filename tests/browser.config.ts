import { defineConfig } from '@playwright/test'

const origin = 'http://127.0.0.1:5193'
export default defineConfig({
  testDir: './browser',
  testMatch: '**/*.browser.test.{ts,tsx}',
  outputDir: './browser/test-results',
  workers: 1,
  reporter: 'list',
  use: { baseURL: origin, locale: 'zh-CN' },
  webServer: {
    cwd: '..',
    command: 'pnpm --filter @yuibook/web exec vite --config src/testing/vite.config.ts --host 127.0.0.1 --port 5193 --strictPort --bypass-lock',
    url: `${origin}/src/testing/browser.html`,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
})

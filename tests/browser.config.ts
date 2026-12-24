import { defineConfig } from '@playwright/test'

const port = Number(process.env.YUIBOOK_TEST_BROWSER_PORT ?? 5193)
const origin = `http://127.0.0.1:${port}`
export default defineConfig({
  testDir: './browser',
  testMatch: '**/*.browser.test.{ts,tsx}',
  outputDir: './browser/test-results',
  workers: 1,
  reporter: 'list',
  use: { baseURL: origin, locale: 'zh-CN' },
  webServer: {
    cwd: '..',
    command: `pnpm --filter @yuibook/web exec vite --config src/testing/vite.config.ts --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: `${origin}/src/testing/browser.html`,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
})

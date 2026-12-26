import { defineConfig, devices } from '@playwright/test'

const { defaultBrowserType: _a, viewport: _b, deviceScaleFactor: _c, ...ipad } = { ...devices['iPad (gen 7)'] }
const { defaultBrowserType: _d, viewport: _e, deviceScaleFactor: _f, ...phone } = { ...devices['Pixel 7'] }

/**
 * 换同步服务器：真的 HTTPS、两个子域名、几台真的服务器，见 fakes/net.ts。用 pnpm e2e --servers 运行。
 * 和平时的流程分开，因为应用要另外打包一份，写明能连哪几台。服务器由每个测试进程自己开，端口临时找，不会碰到别的。
 */
export default defineConfig({
  testDir: './e2e/servers',
  outputDir: './test-results/servers',
  fullyParallel: true,
  // 每个进程都要开自己的几台服务器，不要太多
  workers: 2,
  // 每条要开几次应用、几台服务器。电脑忙的时候慢得多，等久一点不影响查什么
  timeout: 180_000,
  expect: { timeout: 15_000 },
  retries: 1,
  failOnFlakyTests: true,
  reporter: 'list',
  use: {
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    contextOptions: { reducedMotion: 'reduce' },
    ignoreHTTPSErrors: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true },
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'ipad', use: { ...ipad, browserName: 'webkit', serviceWorkers: 'block', viewport: { width: 1180, height: 820 } } },
    // 证书是临时做的，这样 Service Worker 才肯装
    { name: 'phone', use: { ...phone, browserName: 'chromium', viewport: { width: 360, height: 800 }, launchOptions: { args: ['--ignore-certificate-errors'] } } },
  ],
})

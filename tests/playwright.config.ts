import { defineConfig, devices } from '@playwright/test'
import { serverEnv } from './fakes/serverEnv.ts'

const port = Number(new URL(serverEnv.YUIBOOK_URL).port)
const { defaultBrowserType: _a, viewport: _b, deviceScaleFactor: _c, ...ipad } = { ...devices['iPad (gen 7)'] }
const { defaultBrowserType: _d, viewport: _e, deviceScaleFactor: _f, ...phone } = { ...devices['Pixel 7'] }

/** 通用流程覆盖 iPad 和手机，桌面流程单独运行。画面检查共六种尺寸。见 document/06-测试与部署/测试规范.md */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 6000, toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.002 } },
  // 第二次才过的不算通过，要找出原因
  retries: 1,
  failOnFlakyTests: true,
  reporter: 'list',
  snapshotPathTemplate: '{testDir}/__screenshots__/{projectName}/{arg}{ext}',
  use: {
    baseURL: `http://localhost:${port}`,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    contextOptions: { reducedMotion: 'reduce' },
    actionTimeout: 6000,
    navigationTimeout: 20_000,
    // 不录像，也不连续截图：它们会拖慢每个测试，iPad 的内核里还会让按钮偶尔点不到。失败时仍有截图和每一步的页面
    trace: { mode: 'retain-on-failure', screenshots: false, snapshots: true, sources: true },
    screenshot: 'only-on-failure',
  },
  webServer: [
    { command: `pnpm --filter @yuibook/web preview --bypass-lock --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, cwd: '..', env: { YUIBOOK_PORT: serverEnv.YUIBOOK_PORT } },
    { command: 'node fakes/startServer.ts', url: `http://localhost:${serverEnv.YUIBOOK_PORT}/api/health`, reuseExistingServer: false },
  ],
  projects: [
    // Playwright WebKit 启用 Service Worker 时会绕过 context.route（导致假 AI 服务与外网拦截失效）；SW 离线与更新仅在 Chromium 测，真机在 Safari 复核。见 document/06-测试与部署/测试规范.md
    { name: 'ipad', testDir: './e2e/flows', use: { ...ipad, browserName: 'webkit', serviceWorkers: 'block', viewport: { width: 1180, height: 820 } } },
    { name: 'phone', testDir: './e2e/flows', use: { ...phone, browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    // 电脑：真的鼠标和滚轮，不是拉宽了的触摸设备。窗口多大由每个测试自己定
    // 长章逐帧采样和立即反向滚动依赖真实的帧间隔，避免另一个桌面用例同时排版长章。
    { name: 'desktop', testDir: './e2e/desktop', workers: 1, use: { browserName: 'chromium', viewport: { width: 1920, height: 960 } } },
    { name: 'screen-ipad', testDir: './e2e/screens', use: { ...ipad, browserName: 'webkit', serviceWorkers: 'block', viewport: { width: 1180, height: 820 } } },
    { name: 'screen-ipad-portrait', testDir: './e2e/screens', use: { ...ipad, browserName: 'webkit', serviceWorkers: 'block', viewport: { width: 820, height: 1180 } } },
    { name: 'screen-phone', testDir: './e2e/screens', use: { ...phone, browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    // 支持的最窄的手机
    { name: 'screen-phone-small', testDir: './e2e/screens', use: { ...phone, browserName: 'chromium', viewport: { width: 360, height: 800 } } },
    { name: 'screen-desktop', testDir: './e2e/screens', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'screen-wide', testDir: './e2e/screens', use: { browserName: 'chromium', viewport: { width: 2560, height: 1440 } } },
  ],
})

import { defineConfig } from '@playwright/test'

/**
 * Windows 桌面版：打开真的 Electron，不是浏览器模拟。用 pnpm desktop:test 运行。
 * 每条测试用自己的资料文件夹；上网一律经过 fakes/net.ts 的代理，名单以外的地址连不上，AI 服务是假的。
 * 带 @alone 的几条要用整个 Windows 的焦点、媒体控制和快捷键，不能和别的窗口同时开着。desktop.mjs 让它们最后一条一条地跑。
 * 装好的安装包另外检查，见 document/06-测试与部署/Windows桌面版.md。
 */
export default defineConfig({
  testDir: './windows',
  outputDir: './test-results/windows',
  fullyParallel: true,
  // 并行冷启动多套 Electron 时，系统同步和首屏会同时超时。安装、发布和日常默认串行。
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: 'list',
  use: { actionTimeout: 15_000, navigationTimeout: 30_000 },
})

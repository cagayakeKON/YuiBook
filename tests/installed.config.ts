import { defineConfig } from '@playwright/test'

/**
 * 装好的 Windows 桌面版：真的运行安装程序、升级和卸载。用 pnpm desktop:installed 运行，先要有 pnpm desktop:rehearse 做的两个版本。
 * 只在碰不到用户自己的开始菜单、注册表和默认程序的地方运行，见 installed/home.ts。
 */
export default defineConfig({
  testDir: './installed',
  outputDir: './test-results/installed',
  workers: 1,
  timeout: 300_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: 'list',
  use: { actionTimeout: 15_000, navigationTimeout: 30_000 },
})

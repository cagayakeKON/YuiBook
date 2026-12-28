import { availableParallelism } from 'node:os'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // 词典、文件同步和浏览器回归同时运行时，避免每个逻辑核都启动独立测试进程。
    maxWorkers: Math.min(4, availableParallelism()),
    include: [
      'packages/**/*.test.{ts,tsx}',
      'apps/web/src/**/*.test.{ts,tsx}',
      'apps/server/src/**/*.test.{ts,tsx}', // 桌面版的测试要真的 Windows 路径和文件规则，CI 里有单独的 Windows 任务
      ...(process.platform === 'win32' ? ['apps/desktop/src/**/*.test.ts'] : []),
      'tests/sync/**/*.test.{ts,tsx}',
    ],
    exclude: [...configDefaults.exclude, '**/*.browser.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'packages/locales/index.ts', 'apps/server/src/**/*.ts', 'apps/web/src/engine/**/*.ts', 'apps/web/src/data/**/*.ts'],
      exclude: ['**/*.test.{ts,tsx}', '**/types.ts', 'apps/server/src/{main,cli}.ts', 'apps/server/src/testing/**'],
      thresholds: { statements: 90, branches: 80, functions: 90, lines: 90 },
      reporter: ['text', 'html'],
    },
  },
})

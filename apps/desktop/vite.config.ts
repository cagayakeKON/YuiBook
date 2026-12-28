import { builtinModules } from 'node:module'
import { defineConfig } from 'vite'

/**
 * 主进程、后台进程和三份预加载。沙盒里的预加载不能再引用别的文件，所以每份单独打包成一个。
 * 由 scripts/desktop.mjs 按 mode 依次调用：main、app、mini、quick。
 */
export default defineConfig(({ mode }) => {
  const preload = mode !== 'main'
  const { YUIBOOK_CHANNEL: channel = 'dev', YUIBOOK_VERSION_NAME: version = '0.0.0', YUIBOOK_DESKTOP_FEED: feed = '', YUIBOOK_DESKTOP_PUBLISHER: publisher = '', YUIBOOK_DESKTOP_THUMBPRINT: thumbprint = '' } = process.env
  return {
    define: { __CHANNEL__: JSON.stringify(channel), __VERSION__: JSON.stringify(version), __FEED__: JSON.stringify(feed), __PUBLISHER__: JSON.stringify(publisher), __THUMBPRINT__: JSON.stringify(channel === 'release' ? '' : thumbprint) },
    publicDir: false,
    resolve: { conditions: ['node'] },
    build: {
      target: 'node24',
      outDir: preload ? 'dist/preload' : 'dist',
      emptyOutDir: false,
      minify: channel === 'release',
      rolldownOptions: {
        platform: 'node',
        input: preload ? { [mode]: `src/preload/${mode}.ts` } : { main: 'src/main/index.ts', worker: 'src/worker/index.ts' },
        external: ['electron', /^node:/, ...builtinModules],
        output: preload ? { format: 'cjs', entryFileNames: '[name].cjs', codeSplitting: false } : { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'shared-[hash].mjs' },
      },
    },
  }
})

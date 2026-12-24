import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/** 浏览器单测只载入待测模块，独立缓存，不启动同步服务和应用入口。 */
export default defineConfig({
  plugins: [react()],
  cacheDir: 'node_modules/.vite-browser',
  optimizeDeps: { entries: ['src/testing/browser.tsx'], exclude: ['lindera-wasm'] },
  server: { hmr: false },
})

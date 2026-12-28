import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { buildServiceWorkerSource } from '../../pwa.ts'
import { audioResponse } from '../platform/web/swCore.ts'
import { wavOf } from './narrate.ts'

/** 浏览器单测只载入待测模块，独立缓存，不启动同步服务和应用入口。 */
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'recording-test',
      configureServer(server) {
        server.middlewares.use('/test-sw.js', (_, res) => {
          res.setHeader('Content-Type', 'text/javascript')
          res.end(buildServiceWorkerSource({ version: 'test', dictVersion: 'test', core: [], onDemand: [], dictionary: [] }))
        })
        let wav: Blob | undefined
        server.middlewares.use('/test.wav', async (req, res) => {
          wav ??= wavOf(new Float32Array(540 * 8000))
          const reply = audioResponse(wav, req.headers.range ?? null)
          res.writeHead(reply.status, Object.fromEntries(reply.headers))
          res.end(new Uint8Array(await reply.arrayBuffer()))
        })
      },
    },
  ],
  cacheDir: 'node_modules/.vite-browser',
  // 每个测试画面都先扫一遍。漏了的话，第一次跑时中途发现新的包会刷新页面，刚放上去的画面就没了
  optimizeDeps: { entries: ['src/testing/browser.tsx', 'src/testing/*Browser.tsx'], exclude: ['lindera-wasm'] },
  server: { hmr: false },
})

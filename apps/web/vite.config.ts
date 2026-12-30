import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { pwaPlugin } from './pwa.ts'

/** 同步服务器由用户在设置里选择。只为同步 API 和录音路径放开 HTTPS 域名与端口。
 * 开发环境另允许本机 HTTP。脚本、图片和表单沿用原来的限制。
 */
const syncSources = (dev: boolean, path: string) => [`https://*:*${path}`, ...(dev ? [`http://localhost:*${path}`, `http://127.0.0.1:*${path}`] : [])].join(' ')

export const contentSecurityPolicy = (dev: boolean, apk = false) =>
  [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${dev ? " 'unsafe-inline'" : ''}`,
    // MUI 把样式写在页面里
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    `media-src 'self' blob: data: ${syncSources(dev, '/api/files/listen/')}`,
    "font-src 'self' data:",
    // APK 用 fetch 读取本地录音和朗读的对象 URL，再交给 Media3。网页直接用 <audio>。
    `connect-src 'self'${apk ? ' blob:' : ''} https://openrouter.ai https://api.deepgram.com ${syncSources(dev, '/api/')}${dev ? ' ws:' : ''}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')

/** 桌面版自带全部文件：不登记 Service Worker，也没有网页清单可装 */
const desktopPage: Plugin = {
  name: 'yuibook-desktop',
  config: () => ({ define: { __YUIBOOK_SW__: 'false' } }),
  transformIndexHtml: (html) => html.replace(/^\s*<(?:link rel="(?:manifest|apple-touch-icon)"|meta name="(?:apple-)?mobile-web-app-).*\n/gm, ''),
}

const policy = (dev: boolean): Plugin => ({
  name: 'yuibook-policy',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(dev, process.env.YUIBOOK_APK_DEBUG !== undefined) },
    },
  ],
})

/** 同步服务。和应用同一个网址，正式用时由 Caddy 分开 */
const service = { target: `http://localhost:${process.env.YUIBOOK_PORT ?? 5182}` }
const proxy = { '/api': service, '/mcp': service, '/.well-known': service }

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), policy(command === 'serve'), mode === 'desktop' ? desktopPage : pwaPlugin(command === 'serve')],
  server: { port: 5180, strictPort: true, proxy },
  preview: { port: 5181, strictPort: true, proxy },
  // 后台线程里也要能分开读：词典和英语的分词，用到时才取
  worker: { format: 'es' },
  // 开发时：后台线程里的库先准备好，免得第一次导入时整页重新打开。lindera 要按原来的位置找它的 wasm，不能搬
  optimizeDeps: { include: ['fflate', '@yuibook/importer > htmlparser2', '@yuibook/importer > pdfjs-dist/legacy/build/pdf.mjs', '@yuibook/importer > pdfjs-dist/legacy/build/pdf.worker.mjs', '@yuibook/languages > compromise'], exclude: ['lindera-wasm'] },
  build: {
    target: 'es2024',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      // account.html 是授权的那一页，只在网站上。桌面版另有两扇小窗
      input: mode === 'desktop' ? ['index.html', 'mini.html', 'quick.html'] : ['index.html', 'account.html'],
      // 示例和图片随页面一起读完，单独打包让应用更新时能继续复用没有改变的内容。
      output: {
        codeSplitting: {
          groups: [
            { name: 'sample-images', test: /\/(?:sampleCovers\.ts|notice(?:-wide)?\.jpg\?inline)$/ },
            { name: 'sample-books', test: /\/data\/content\/samples\/.*\.json$/ },
          ],
        },
      },
    },
  },
}))

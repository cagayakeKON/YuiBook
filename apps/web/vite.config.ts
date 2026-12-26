import react from '@vitejs/plugin-react'
import { readAddresses } from '@yuibook/shared'
import { defineConfig, type Plugin } from 'vite'
import { pwaPlugin } from './pwa.ts'

/** 网页能连的只有这几处：自己，还有用户自己填了密钥的两个服务 */
const SERVICES = 'https://openrouter.ai https://api.deepgram.com'
/**
 * 用户还可以选哪几台别处的同步服务器，打包时用 YUIBOOK_SYNC_SERVERS 一个个写明，平时没有。
 * 安全策略和应用用同一份：不在里面的地址，应用先说明白，浏览器也不放行。http 只收本机的，给开发和测试用。
 */
const SYNC_SERVERS = readAddresses(process.env.YUIBOOK_SYNC_SERVERS ?? '', true)
if (!SYNC_SERVERS) throw new Error('YUIBOOK_SYNC_SERVERS 要写完整的 https 地址，用逗号隔开，不能带路径或通配符')
/**
 * 只运行自己的脚本，只连上面几处。书里就算混进了脚本，也跑不起来，密钥也送不出去。
 * 开发时热更新要用写在页面里的脚本和 ws，所以放开那两样，别的都一样，免得到上线才发现连不上。
 */
export const contentSecurityPolicy = (dev: boolean, servers: readonly string[] = SYNC_SERVERS) =>
  [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${dev ? " 'unsafe-inline'" : ''}`,
    // MUI 把样式写在页面里
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    ["media-src 'self' blob: data:", ...servers].join(' '),
    "font-src 'self' data:",
    ["connect-src 'self'", SERVICES, ...servers, ...(dev ? ['ws:'] : [])].join(' '),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')

const policy = (dev: boolean): Plugin => ({
  name: 'yuibook-policy',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(dev) },
    },
  ],
})

/** 同步服务。和应用同一个网址，正式用时由 Caddy 分开 */
const service = { target: `http://localhost:${process.env.YUIBOOK_PORT ?? 5182}` }
const proxy = { '/api': service, '/mcp': service, '/.well-known': service }

export default defineConfig(({ command }) => ({
  define: { 'import.meta.env.YUIBOOK_SYNC_SERVERS': JSON.stringify(SYNC_SERVERS.join(' ')) },
  plugins: [react(), policy(command === 'serve'), pwaPlugin(command === 'serve')],
  server: { port: 5180, strictPort: true, proxy },
  preview: { port: 5181, strictPort: true, proxy },
  // 后台线程里也要能分开读：词典和英语的分词，用到时才取
  worker: { format: 'es' },
  // 开发时：后台线程里的库先准备好，免得第一次导入时整页重新打开。lindera 要按原来的位置找它的 wasm，不能搬
  optimizeDeps: { include: ['fflate', '@yuibook/importer > htmlparser2', '@yuibook/languages > compromise'], exclude: ['lindera-wasm'] },
  build: {
    target: 'es2024',
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      // account.html 是授权的那一页
      input: ['index.html', 'account.html'],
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

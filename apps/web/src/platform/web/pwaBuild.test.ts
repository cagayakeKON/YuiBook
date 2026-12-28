import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import { describe, expect, test } from 'vitest'
import { APP_MANIFEST, type BundleEntryLike, buildServiceWorkerSource, classifyBundle, isDevSwEnabled, pwaPlugin, readDictionaryInfo } from '../../../pwa.ts'

const readRepoFile = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)))

function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

describe('PWA 清单、图标、构建分类与 Caddy 路由', () => {
  test('清单包含稳定应用 ID、根启动地址和作用域、独立显示模式及分离的标准/可遮罩图标', () => {
    expect(APP_MANIFEST).toMatchObject({
      id: '/',
      name: 'YuiBook',
      short_name: 'YuiBook',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#fcf8ff',
      background_color: '#fcf8ff',
    })
    expect(APP_MANIFEST.icons).toEqual([
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ])
    expect(pngSize(readRepoFile('../../../public/icons/icon-192.png'))).toEqual({ width: 192, height: 192 })
    expect(pngSize(readRepoFile('../../../public/icons/icon-512.png'))).toEqual({ width: 512, height: 512 })
    expect(pngSize(readRepoFile('../../../public/icons/icon-maskable-192.png'))).toEqual({ width: 192, height: 192 })
    expect(pngSize(readRepoFile('../../../public/icons/icon-maskable-512.png'))).toEqual({ width: 512, height: 512 })
    expect(pngSize(readRepoFile('../../../public/icons/apple-touch-icon.png'))).toEqual({ width: 180, height: 180 })
  })

  test('只给主应用入口挂载清单和 Apple 主屏幕图标，授权页 account.html 不挂载', () => {
    const indexHtml = readRepoFile('../../../index.html').toString('utf8')
    const accountHtml = readRepoFile('../../../account.html').toString('utf8')
    expect(indexHtml).toContain('rel="manifest" href="/manifest.webmanifest"')
    expect(indexHtml).toContain('rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png"')
    expect(accountHtml).not.toContain('manifest.webmanifest')
    expect(accountHtml).not.toContain('apple-mobile-web-app-capable')
  })

  test('按构建产物精确区分核心预缓存、按需资源、词典并排除授权页独有文件，不受 2 MiB 限制', () => {
    const bigSample = 'x'.repeat(2_600_000)
    const bundle: Record<string, BundleEntryLike> = {
      'index.html': {
        type: 'asset',
        fileName: 'index.html',
        source: '<html><head><link rel="stylesheet" href="/assets/app-1.css"><script type="module" src="/assets/main-1.js"></script></head></html>',
      },
      'account.html': {
        type: 'asset',
        fileName: 'account.html',
        source: '<html><head><link rel="stylesheet" href="/assets/consent-1.css"><script type="module" src="/assets/consent-1.js"></script></head></html>',
      },
      'assets/main-1.js': {
        type: 'chunk',
        fileName: 'assets/main-1.js',
        imports: ['assets/shared-1.js', 'assets/sample-books-1.js'],
        viteMetadata: { importedCss: ['assets/app-1.css'], importedAssets: ['assets/shippori-1.woff2', 'assets/book-worker-1.js'] },
        code: 'console.log("main")',
      },
      'assets/shared-1.js': { type: 'chunk', fileName: 'assets/shared-1.js', code: 'export const shared = 1' },
      'assets/sample-books-1.js': { type: 'chunk', fileName: 'assets/sample-books-1.js', code: bigSample },
      'assets/app-1.css': { type: 'asset', fileName: 'assets/app-1.css', source: 'body{}' },
      'assets/shippori-1.woff2': { type: 'asset', fileName: 'assets/shippori-1.woff2', source: new Uint8Array([1, 2]) },
      'assets/book-worker-1.js': { type: 'asset', fileName: 'assets/book-worker-1.js', source: 'self.onmessage=()=>{}' },
      'assets/lindera_bg-1.wasm': { type: 'asset', fileName: 'assets/lindera_bg-1.wasm', source: new Uint8Array([0, 97, 115, 109]) },
      'assets/consent-1.js': { type: 'chunk', fileName: 'assets/consent-1.js', imports: ['assets/shared-1.js'], viteMetadata: { importedCss: ['assets/consent-1.css'] }, code: 'console.log("consent")' },
      'assets/consent-1.css': { type: 'asset', fileName: 'assets/consent-1.css', source: '.consent{}' },
    }

    const first = classifyBundle(bundle, { dict: readDictionaryInfo() })
    expect(first.core).toContain('/index.html')
    expect(first.core).toContain('/manifest.webmanifest')
    expect(first.core).toContain('/assets/main-1.js')
    expect(first.core).toContain('/assets/shared-1.js')
    expect(first.core).toContain('/assets/sample-books-1.js')
    expect(first.core).toContain('/assets/app-1.css')
    expect(first.core).toContain('/words/ja.bin')
    expect(first.core).toContain('/words/en.bin')

    expect(first.onDemand).toContain('/assets/shippori-1.woff2')
    expect(first.onDemand).toContain('/assets/book-worker-1.js')
    expect(first.onDemand).toContain('/assets/lindera_bg-1.wasm')
    expect(first.onDemand).toContain('/samples/yume/audio.mp3')
    expect(first.dictionary).toEqual(['/dict/ipadic-7.4.2.zip'])
    expect(first.dictVersion).toBe('7.4.2')

    for (const excluded of ['/account.html', '/assets/consent-1.js', '/assets/consent-1.css']) {
      expect(first.core).not.toContain(excluded)
      expect(first.onDemand).not.toContain(excluded)
    }

    // 任意核心产物变化都会产生新的构建版本号。
    const changed = classifyBundle({ ...bundle, 'assets/main-1.js': { ...(bundle['assets/main-1.js'] as Extract<BundleEntryLike, { type: 'chunk' }>), code: 'console.log("main-v2")' } }, { dict: readDictionaryInfo() })
    expect(changed.version).not.toBe(first.version)

    // 安装不会抢占旧页。仅多窗口保存和最终核对后允许主动激活。
    const swScript = buildServiceWorkerSource(first)
    expect(() => new Script(swScript)).not.toThrow()
    expect(swScript).toContain(first.version)
    expect(swScript.match(/\bskipWaiting\s*\(/g)).toHaveLength(1)
    expect(swScript.indexOf('await check()')).toBeLessThan(swScript.indexOf('await scope.skipWaiting()'))
  })

  test('开发环境默认关闭持久 Service Worker，构建插件排在 HTML 产物之后，部署路由包含 /settings 且保留 /link 并排除授权页', () => {
    expect(isDevSwEnabled({})).toBe(false)
    expect(isDevSwEnabled({ YUIBOOK_DEV_SW: '0' })).toBe(false)
    expect(isDevSwEnabled({ YUIBOOK_DEV_SW: '1' })).toBe(true)
    expect(pwaPlugin(false).enforce).toBe('post')

    const caddy = readRepoFile('../../../../../deploy/Caddyfile').toString('utf8')
    expect(caddy).toMatch(/@page\s+path[^\n]*\/settings\b/)
    expect(caddy).toMatch(/@page\s+path[^\n]*\/link\b/)
    expect(caddy).not.toMatch(/@page\s+path[^\n]*\/account\.html/)
    expect(caddy).toContain('application/manifest+json')
  })
})

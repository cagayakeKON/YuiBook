import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import type { SwManifest } from './src/platform/web/swCore.ts'

export const APP_MANIFEST = {
  id: '/',
  name: 'YuiBook',
  short_name: 'YuiBook',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: '#fcf8ff',
  background_color: '#fcf8ff',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
} as const

export const STATIC_CORE_PUBLIC = ['/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-192.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png', '/words/ja.bin', '/words/en.bin'] as const

export const STATIC_ON_DEMAND_PUBLIC = ['/samples/yume/audio.mp3'] as const

export interface BundleChunkLike {
  type: 'chunk'
  fileName: string
  imports?: readonly string[]
  dynamicImports?: readonly string[]
  facadeModuleId?: string | null
  code?: string
  viteMetadata?: {
    importedCss?: Iterable<string>
    importedAssets?: Iterable<string>
  }
}

export interface BundleAssetLike {
  type: 'asset'
  fileName: string
  source: string | Uint8Array
}

export type BundleEntryLike = BundleChunkLike | BundleAssetLike

const PUBLIC_DIR = fileURLToPath(new URL('./public/', import.meta.url))
const SW_CORE_PATH = fileURLToPath(new URL('./src/platform/web/swCore.ts', import.meta.url))
const DICTIONARY_TS_PATH = fileURLToPath(new URL('./src/engine/text/dictionary.ts', import.meta.url))

const ON_DEMAND_EXT = /\.(?:woff2?|ttf|otf|wasm)$/i
const WORKER_SOURCE = /[\\/]src[\\/]workers[\\/]/
const ASSET_REF = /(?:src|href)="\/?([^"?#]+)"/g

const toText = (source: string | Uint8Array): string => (typeof source === 'string' ? source : Buffer.from(source).toString('utf8'))
const normalizeFile = (name: string): string => name.replace(/^\/+/, '')
const asUrl = (name: string): string => `/${normalizeFile(name)}`

export function readDictionaryInfo(source = readFileSync(DICTIONARY_TS_PATH, 'utf8')): { url: string; version: string } {
  const match = /dict\/ipadic-([0-9][0-9A-Za-z._-]*)\.zip/.exec(source)
  const version = match?.[1] ?? '7.4.2'
  return { url: `/dict/ipadic-${version}.zip`, version }
}

function htmlRefs(bundle: Record<string, BundleEntryLike>, htmlName: string): string[] {
  const entry = bundle[htmlName]
  if (entry?.type !== 'asset') return []
  const refs: string[] = []
  for (const match of toText(entry.source).matchAll(ASSET_REF)) {
    const raw = match[1]
    if (!raw || /^(?:https?:|data:|blob:)/.test(raw)) continue
    const file = normalizeFile(raw)
    if (file in bundle) refs.push(file)
  }
  return refs
}

function walkGraph(bundle: Record<string, BundleEntryLike>, roots: readonly string[], skipWorkers: boolean): Set<string> {
  const visited = new Set<string>()
  const pending = [...roots]
  while (pending.length) {
    const file = pending.pop()
    if (!file || visited.has(file)) continue
    const entry = bundle[file]
    if (!entry) continue
    if (skipWorkers && entry.type === 'chunk' && entry.facadeModuleId && WORKER_SOURCE.test(entry.facadeModuleId)) continue
    visited.add(file)
    if (entry.type !== 'chunk') continue
    for (const next of entry.imports ?? []) pending.push(normalizeFile(next))
    for (const next of entry.dynamicImports ?? []) pending.push(normalizeFile(next))
    for (const css of entry.viteMetadata?.importedCss ?? []) pending.push(normalizeFile(css))
    for (const asset of entry.viteMetadata?.importedAssets ?? []) pending.push(normalizeFile(asset))
  }
  return visited
}

export function classifyBundle(
  bundle: Record<string, BundleEntryLike>,
  options: {
    dict?: { url: string; version: string }
    swSource?: string
    publicHashes?: readonly string[]
  } = {},
): SwManifest {
  const dict = options.dict ?? readDictionaryInfo()
  const appGraph = walkGraph(bundle, htmlRefs(bundle, 'index.html'), true)
  const accountGraph = walkGraph(bundle, htmlRefs(bundle, 'account.html'), false)
  const accountOnly = new Set<string>(['account.html'])
  for (const file of accountGraph) if (!appGraph.has(file)) accountOnly.add(file)

  const workerRoots = Object.values(bundle)
    .filter((entry): entry is BundleChunkLike => entry.type === 'chunk' && Boolean(entry.facadeModuleId && WORKER_SOURCE.test(entry.facadeModuleId)))
    .map((entry) => entry.fileName)
  const workerGraph = walkGraph(bundle, workerRoots, false)

  const core = new Set<string>(STATIC_CORE_PUBLIC)
  const onDemand = new Set<string>(STATIC_ON_DEMAND_PUBLIC)

  for (const [key, entry] of Object.entries(bundle)) {
    const file = normalizeFile(entry.fileName || key)
    if (file.endsWith('.map') || file === 'sw.js' || file === 'manifest.webmanifest' || accountOnly.has(file)) continue
    if (file === 'index.html') {
      core.add('/index.html')
      continue
    }
    if (ON_DEMAND_EXT.test(file)) {
      onDemand.add(asUrl(file))
      continue
    }
    // Vite 将模块 Worker 及其拆分产物作为静态资源或独立 worker 入口产出，按需下载并随构建版本匹配。
    if ((entry.type === 'asset' && file.endsWith('.js')) || (workerGraph.has(file) && !appGraph.has(file))) {
      onDemand.add(asUrl(file))
      continue
    }
    if (appGraph.has(file)) core.add(asUrl(file))
    else onDemand.add(asUrl(file))
  }

  const coreList = [...core].sort()
  const onDemandList = [...onDemand].sort()
  const dictionaryList = [dict.url]

  const hash = createHash('sha256')
  hash.update(JSON.stringify(APP_MANIFEST))
  hash.update(options.swSource ?? '')
  for (const extra of options.publicHashes ?? []) hash.update(extra)
  for (const url of coreList) {
    hash.update(url)
    const entry = bundle[normalizeFile(url)]
    if (entry) hash.update(entry.type === 'chunk' ? (entry.code ?? '') : entry.source)
  }
  for (const url of onDemandList) hash.update(url)
  for (const url of dictionaryList) hash.update(url)

  return {
    version: hash.digest('hex').slice(0, 12),
    dictVersion: dict.version,
    core: coreList,
    onDemand: onDemandList,
    dictionary: dictionaryList,
  }
}

function hashPublicFiles(): string[] {
  const hashes: string[] = []
  for (const url of STATIC_CORE_PUBLIC) {
    const path = `${PUBLIC_DIR}${normalizeFile(url)}`
    if (!existsSync(path)) continue
    const digest = createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 12)
    hashes.push(`${url}:${digest}`)
  }
  return hashes
}

export function buildServiceWorkerSource(manifest: SwManifest, swCoreSource = readFileSync(SW_CORE_PATH, 'utf8')): string {
  const stripped = stripTypeScriptTypes(swCoreSource)
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|const|let|var)\b)/gm, '')
    .trim()
  return `(() => {\n'use strict';\nconst MANIFEST = ${JSON.stringify(manifest)};\n${stripped}\nattachServiceWorker(self, MANIFEST);\n})();\n`
}

export function isDevSwEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.YUIBOOK_DEV_SW === '1'
}

export function pwaPlugin(dev: boolean): Plugin {
  const manifestJson = `${JSON.stringify(APP_MANIFEST, null, 2)}\n`
  const swEnabled = !dev || isDevSwEnabled()
  return {
    name: 'yuibook-pwa',
    enforce: 'post',
    config() {
      return {
        define: {
          __YUIBOOK_SW__: JSON.stringify(swEnabled),
        },
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path === '/manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache')
          res.end(manifestJson)
          return
        }
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path === '/manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache')
        } else if (path === '/sw.js') {
          res.setHeader('Cache-Control', 'no-cache')
        }
        next()
      })
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifestJson })
        if (!swEnabled) return
        const swCoreSource = readFileSync(SW_CORE_PATH, 'utf8')
        const manifest = classifyBundle(bundle as Record<string, BundleEntryLike>, {
          dict: readDictionaryInfo(),
          swSource: swCoreSource,
          publicHashes: hashPublicFiles(),
        })
        if (!manifest.core.includes('/index.html') || !manifest.core.some((url) => url.startsWith('/assets/') && url.endsWith('.js'))) {
          this.error('PWA Service Worker manifest is missing /index.html or main JS chunks from core precache.')
        }
        const source = buildServiceWorkerSource({ ...manifest, confirmed: true }, swCoreSource)
        this.emitFile({ type: 'asset', fileName: 'sw.js', source })
        const entry = htmlRefs(bundle as Record<string, BundleEntryLike>, 'index.html').find((file) => /^assets\/index-[\w-]+\.js$/.test(file))
        const chunk = entry && bundle[entry]
        if (!entry || !chunk || chunk.type !== 'chunk') this.error('Missing application entry')
        const sha = (s: string) => createHash('sha256').update(s).digest('hex')
        this.emitFile({
          type: 'asset',
          fileName: 'yuibook-update.json',
          source: JSON.stringify({
            webBuildId: manifest.version,
            webVersion: process.env.YUIBOOK_VERSION_NAME || manifest.version,
            entry: '/' + entry,
            entrySha256: sha(chunk.code),
            swSha256: sha(source),
          }),
        })
      },
    },
  }
}

import { readdirSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.zip': 'application/zip',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
}
/** 刷新以后还能打开的画面，和 apps/web/src/navigation.ts 一致 */
const ROUTES = /^\/(?:$|favorites$|lookup$|settings$|link$|read\/[^/]+(?:\/[^/]+)*$)/

export interface Assets {
  root: string
  files: ReadonlyMap<string, number>
}
/** 打包进来的文件先列一遍。请求只能落在这张表里，拼不出别处的路径 */
export function listAssets(root: string): Assets {
  const files = new Map<string, number>()
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files.set(`/${path.slice(root.length + 1).replaceAll('\\', '/')}`, statSync(path).size)
  }
  return { root, files }
}

const refuse = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

export function readRange(header: string | null, size: number): { from: number; to: number } | 'bad' | null {
  if (!header) return null
  const [, a = '', b = ''] = /^bytes=(\d*)-(\d*)$/.exec(header) ?? []
  if (!a && !b) return 'bad'
  const from = a ? Number(a) : Math.max(0, size - Number(b))
  const to = a && b ? Math.min(Number(b), size - 1) : size - 1
  return from > to || from >= size ? 'bad' : { from, to }
}

/** 只回答 https://localhost 上打包好的文件。没有登记的画面和接口都是 404，不拿首页充数 */
export async function serveLocal(assets: Assets, request: { method: string; url: string; headers: Headers }): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(405)
  let path: string
  try {
    path = decodeURIComponent(new URL(request.url).pathname)
  } catch {
    return refuse(400)
  }
  const page = ROUTES.test(path)
  const file = page ? '/index.html' : path
  const size = assets.files.get(file)
  if (size === undefined) return refuse(404)
  const html = file.endsWith('.html')
  const headers = new Headers({
    'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'cache-control': file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
    ...(html && { 'cross-origin-opener-policy': 'same-origin', 'referrer-policy': 'no-referrer' }),
  })
  const range = readRange(request.headers.get('range'), size)
  if (range === 'bad') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
  const { from, to } = range ?? { from: 0, to: size - 1 }
  headers.set('content-length', String(size ? to - from + 1 : 0))
  if (range) headers.set('content-range', `bytes ${from}-${to}/${size}`)
  // 整个读：分段打开安装包里的文件，会先在临时文件夹里解出一份
  const body = request.method === 'HEAD' || !size ? null : new Uint8Array(await readFile(join(assets.root, file))).subarray(from, to + 1)
  return new Response(body, { status: range ? 206 : 200, headers })
}

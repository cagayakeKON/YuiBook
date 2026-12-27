import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { contentSecurityPolicy } from '../../../vite.config.ts'

const read = (text: string) => new Map(text.split('; ').map((part) => [part.split(' ')[0], part.split(' ').slice(1)]))

describe('安全策略里的同步服务器', () => {
  test('打包后允许任意 HTTPS 地址的同步接口和录音路径，保留其他来源限制', () => {
    const policy = read(contentSecurityPolicy(false))
    expect(policy.get('connect-src')).toEqual(["'self'", 'https://openrouter.ai', 'https://api.deepgram.com', 'https://*:*/api/'])
    expect(policy.get('media-src')).toEqual(["'self'", 'blob:', 'data:', 'https://*:*/api/files/listen/'])
    expect(policy.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"])
    for (const [name, sources] of policy) {
      if (name !== 'connect-src' && name !== 'media-src') expect(sources.join(' ')).not.toMatch(/https:|\*/)
    }
  })
  test('只有开发服务允许连接本机 HTTP 接口', () => {
    expect(read(contentSecurityPolicy(true)).get('connect-src')).toContain('http://localhost:*/api/')
    expect(contentSecurityPolicy(false)).not.toContain('http:')
  })
  test('只有 APK 允许播放器 fetch 本机录音的 blob 地址，其他策略与网站一致', () => {
    const apk = contentSecurityPolicy(false, true)
    expect(read(apk).get('connect-src')).toContain('blob:')
    expect(apk.replace("connect-src 'self' blob:", "connect-src 'self'")).toBe(contentSecurityPolicy(false))
  })
})
test('打包设置用到的文件，都交给了 Docker', () => {
  const read = (path: string) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), 'utf8')
  const used = [...read('apps/web/vite.config.ts').matchAll(/from '\.\/([^']+)'/g)].map(([, name]) => `!apps/web/${name}`)
  expect(used.length).toBeGreaterThan(0)
  expect(read('.dockerignore').split(/\r?\n/)).toEqual(expect.arrayContaining(used))
})

import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { contentSecurityPolicy } from '../../../vite.config.ts'

const read = (text: string) => new Map(text.split('; ').map((part) => [part.split(' ')[0], part.split(' ').slice(1)]))

describe('安全策略里的同步服务器', () => {
  test('平时没有别的服务器：只连自己和两个 AI 服务，声音只从自己这里来', () => {
    const policy = read(contentSecurityPolicy(false, []))
    expect(policy.get('connect-src')).toEqual(["'self'", 'https://openrouter.ai', 'https://api.deepgram.com'])
    expect(policy.get('media-src')).toEqual(["'self'", 'blob:', 'data:'])
  })
  test('写明的服务器只加到请求和声音里，别的规则一个字都不变', () => {
    const plain = read(contentSecurityPolicy(false, []))
    const listed = read(contentSecurityPolicy(false, ['https://sync.example.com', 'https://two.example.com:8443']))
    const changed = [...listed].filter(([name, value]) => value.join() !== plain.get(name)?.join()).map(([name]) => name)
    expect(changed.sort()).toEqual(['connect-src', 'media-src'])
    for (const name of changed) expect(listed.get(name)).toEqual([...(plain.get(name) ?? []), 'https://sync.example.com', 'https://two.example.com:8443'])
    expect(contentSecurityPolicy(false, ['https://sync.example.com'])).not.toContain('*')
  })
})
test('打包设置用到的文件，都交给了 Docker', () => {
  const read = (path: string) => readFileSync(new URL(`../../../../../${path}`, import.meta.url), 'utf8')
  const used = [...read('apps/web/vite.config.ts').matchAll(/from '\.\/([^']+)'/g)].map(([, name]) => `!apps/web/${name}`)
  expect(used.length).toBeGreaterThan(0)
  expect(read('.dockerignore').split(/\r?\n/)).toEqual(expect.arrayContaining(used))
})

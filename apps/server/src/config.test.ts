import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { readConfig } from './config.ts'
import { openDb } from './db/index.ts'

const right = { YUIBOOK_URL: 'https://yui.test/', YUIBOOK_SECRET: 'k'.repeat(32), YUIBOOK_DATA: '/data' }

test('完整根网址，没写的用默认的', () => {
  expect(readConfig(right)).toEqual({ url: 'https://yui.test', secret: 'k'.repeat(32), data: '/data', port: 5182, behindProxy: false, space: 20 * 1024 ** 3, appSites: [], trustedOrigins: [] })
})
test('公网只接受 HTTPS 根地址', () => {
  for (const url of ['http://yui.test', 'https://yui.test/some/path', 'https://user:secret@yui.test', 'https://yui.test/?x']) expect(() => readConfig({ ...right, YUIBOOK_URL: url })).toThrow(/YUIBOOK_URL/)
})
test('缺了、不对的，说出是哪几个，不说填了什么', () => {
  const start = () => readConfig({ ...right, YUIBOOK_SECRET: 'tooshort', YUIBOOK_URL: 'ftp://yui.test' })
  expect(start).toThrow(/YUIBOOK_URL、YUIBOOK_SECRET/)
  expect(start).not.toThrow(/tooshort/)
})
test('别的网站要一个个写全；通配符、路径、不加密的都不启动', () => {
  const trusted = (text: string, url = right.YUIBOOK_URL) => readConfig({ ...right, YUIBOOK_URL: url, YUIBOOK_TRUSTED_ORIGINS: text }).trustedOrigins
  expect(trusted('https://books.example.com/, https://yui.test https://read.example.com:8443')).toEqual(['https://books.example.com', 'https://read.example.com:8443'])
  for (const bad of ['*', 'https://*.example.com', 'https://books.example.com/app', 'http://books.example.com', 'http://localhost:5181', 'null']) expect(() => trusted(bad), bad).toThrow(/YUIBOOK_TRUSTED_ORIGINS/)
  expect(trusted('http://localhost:5181', 'http://localhost:5190')).toEqual(['http://localhost:5181'])
})
test('数据库关了再打开，东西还在；比程序还新的不动它', () => {
  const folder = mkdtempSync(join(tmpdir(), 'yuibook-'))
  try {
    const file = join(folder, 'a.db')
    const db = openDb(file)
    db.exec("INSERT INTO links (id, hash, kind, created_at, expires_at) VALUES ('1', 'h', 'invite', 1, 2)")
    db.close()
    const again = openDb(file)
    expect(again.prepare('SELECT id FROM links').all()).toEqual([{ id: '1' }])
    again.pragma('user_version = 999')
    again.close()
    expect(() => openDb(file)).toThrow('更高版本')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

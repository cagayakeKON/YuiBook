import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { readConfig } from './config.ts'
import { openDb } from './db/index.ts'

const right = { YUIBOOK_URL: 'https://yui.test/some/path', YUIBOOK_SECRET: 'k'.repeat(32), YUIBOOK_DATA: '/data' }

test('网址只留前面那一段，没写的用默认的', () => {
  expect(readConfig(right)).toEqual({ url: 'https://yui.test', secret: 'k'.repeat(32), data: '/data', port: 5182, behindProxy: false, space: 20 * 1024 ** 3, appSites: [] })
})
test('缺了、不对的，说出是哪几个，不说填了什么', () => {
  const start = () => readConfig({ ...right, YUIBOOK_SECRET: 'tooshort', YUIBOOK_URL: 'ftp://yui.test' })
  expect(start).toThrow(/YUIBOOK_URL、YUIBOOK_SECRET/)
  expect(start).not.toThrow(/tooshort/)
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
    expect(() => openDb(file)).toThrow('更新的版本')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

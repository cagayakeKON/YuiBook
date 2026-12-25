import { readdir, readFile } from 'node:fs/promises'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { accountOf, claim, enter, readSpaces } from './space.ts'

const first = readSpaces(null)
const a = { id: 'a', email: 'a@example.com' }
const b = { id: 'b', email: 'b@example.com' }

describe('一个账号一套存储', () => {
  test('一开始只有没登录时用的那一套，名字和以前一样', () => {
    expect(first).toMatchObject({ now: '', all: [{ key: '', account: null }] })
  })
  test('第一次登录归到账号，退出后是新的一套空的，再登录回到原来那套', () => {
    const mine = claim(first, a)
    expect([mine.now, accountOf(mine)]).toEqual(['', 'a'])
    const out = enter(mine, null)
    expect([out.now, accountOf(out)]).toEqual(['s1', null])
    expect(enter(out, a).now).toBe('')
    expect(enter(enter(out, a), null).now).toBe('s1')
  })
  test('不想放进账号：账号用新的一套，没登录时的还在', () => {
    const mine = enter(first, a)
    expect([mine.now, accountOf(mine)]).toEqual(['s1', 'a'])
    expect(enter(mine, null).now).toBe('')
  })
  test('两个账号各用各的，号不重复', () => {
    const both = enter(enter(claim(first, a), b), null)
    expect(both.all).toEqual([
      { key: '', account: 'a', email: 'a@example.com' },
      { key: 's1', account: 'b', email: 'b@example.com' },
      { key: 's2', account: null },
    ])
  })
  test('别人的、已经有一套的，不能再归过去', () => {
    expect(() => claim(claim(first, a), b)).toThrow('space.taken')
    expect(() => claim(enter(enter(first, a), null), a)).toThrow('space.taken')
  })
  test('损坏的映射不能当访客打开', () => {
    for (const bad of ['', '{', '{}', '{"now":"s9","all":[{"key":"","account":null}],"next":1}', '{"now":"../x","all":[{"key":"../x","account":null}],"next":1}']) expect(() => readSpaces(bad)).toThrow('space.invalid')
  })
})

describe('名字', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })
  const nameIn = async () => (await import('./space.ts')).nameHere('yuibook-content')
  test('页面没有可用的归属存储时不采用窗口名指定的账号库', async () => {
    vi.resetModules()
    vi.stubGlobal('window', {})
    vi.stubGlobal('localStorage', undefined)
    vi.stubGlobal('name', 's1')
    const { SPACE, movedElsewhere } = await import('./space.ts')
    expect(SPACE).toBe('blocked')
    expect(movedElsewhere()).toBe(true)
  })
  test('没有换过账号的，名字不变，以前的数据都在', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null })
    expect(await nameIn()).toBe('yuibook-content')
  })
  test('换过账号的，用那个账号的', async () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(enter(first, a)) })
    expect(await nameIn()).toBe('yuibook-content-s1')
  })
  test('后台线程读不到 localStorage，照开它的那一页说的', async () => {
    vi.stubGlobal('name', 's1')
    expect(await nameIn()).toBe('yuibook-content-s1')
  })
  test('无法读取映射时不暴露原库', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError')
      },
    })
    expect(await nameIn()).not.toBe('yuibook-content')
  })
  test('代码里没有哪个存储的名字忘了分账号', async () => {
    // 静态资源缓存前缀、SW 探针消息类型，以及 Safari/主屏幕提示的当前浏览环境关闭标记，故意留在当前浏览环境而不跟账号切换或同步。
    const browserLocal = ['yuibook-static-', 'yuibook-sw-status', 'yuibook-sw-repair', 'yuibook.pwa.dismissedImportGuide', 'yuibook.pwa.dismissedStandaloneHint']
    const root = new URL('../', import.meta.url)
    const files = (await readdir(root, { recursive: true })).filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$|space\.ts$/.test(f))
    const found = await Promise.all(
      files.map(async (f) =>
        (await readFile(new URL(f.replaceAll('\\', '/'), root), 'utf8')).split('\n').flatMap((line) => {
          if (!/['"`]yuibook(['"`]|[-.])/.test(line) || line.includes('nameHere(')) return []
          if (browserLocal.some((name) => line.includes(name))) return []
          return [`${f}: ${line.trim()}`]
        }),
      ),
    )
    expect(found.flat()).toEqual([])
  })
})

test('拒绝重复的库、账号或会复用旧库的计数器', () => {
  const s = enter(first, a)
  for (const next of [
    { ...s, next: 1 },
    { ...s, all: [...s.all, { key: 's1', account: 'b' }] },
    { ...s, all: [...s.all, { key: 's2', account: 'a' }], next: 3 },
  ])
    expect(() => readSpaces(JSON.stringify(next))).toThrow('space.invalid')
})

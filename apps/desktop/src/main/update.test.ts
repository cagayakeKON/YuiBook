import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { compare, createUpdate, trusted, type WindowsRelease, windowsRelease } from './update.ts'

const FEED = 'https://updates.test/windows-update.json'
const PINNED = 'AB'.repeat(20)
let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yuibook-unit-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** 一个更新源：清单和安装包都能换 */
function source(over: Partial<WindowsRelease> = {}) {
  const installer = Buffer.from('installer-bytes-of-the-new-version')
  const release: WindowsRelease = { schemaVersion: 1, appId: 'app.yuibook.desktop.test', versionName: '0.2.0', installer: 'YuiBook-Test-Setup-0.2.0.exe', sizeBytes: installer.length, sha256: createHash('sha256').update(installer).digest('hex'), notes: { 'zh-Hans': '新版' }, ...over }
  const seen: { url: string; range: string | null }[] = []
  const state = {
    feed: () => Response.json(release) as Response,
    file: (range: string | null) => (range ? new Response(installer.subarray(Number(/\d+/.exec(range)?.[0])), { status: 206 }) : new Response(installer)),
    signature: { status: 'UnknownError', thumbprint: PINNED, subject: 'CN=YuiBook Test' },
    free: 1e12,
    online: true,
    launch: async (): Promise<void> => undefined,
  }
  const holds: boolean[] = []
  const launched: string[] = []
  const told: string[] = []
  const open = (version = '0.1.0', trust = { publisher: '', pinned: PINNED }) =>
    createUpdate({
      version,
      appId: 'app.yuibook.desktop.test',
      feed: FEED,
      trust,
      folder: () => join(root, 'updates'),
      state: join(root, 'update.json'),
      fetch: async (url, init) => {
        const range = new Headers(init.headers).get('range')
        seen.push({ url, range })
        return url === FEED ? state.feed() : state.file(range)
      },
      online: () => state.online,
      signature: async () => state.signature,
      launch: async (path) => {
        await state.launch()
        launched.push(path)
      },
      hold: async (on) => void holds.push(on),
      tell: (s) => told.push(s.stage),
      free: () => state.free,
    })
  return { installer, release, seen, state, holds, launched, told, open, target: `${release.versionName}-${release.sha256}` }
}

test('有新版：下载、核对大小、摘要和发布者以后才说可以安装；安装前再核对一遍，停收新的付费请求', async () => {
  const s = source()
  const update = s.open()
  await update.check(true)
  await update.idle()
  expect(update.state()).toMatchObject({ stage: 'ready', current: '0.1.0', latest: '0.2.0', target: s.target, notes: { 'zh-Hans': '新版' } })
  expect(s.told).toEqual(['downloading', 'verifying', 'ready'])
  // 没有准备就点安装的，不装
  expect((await update.install(s.target)).stage).toBe('blocked')
  expect((await update.prepare(s.target)).stage).toBe('ready')
  expect(s.holds).toEqual([true])
  expect((await update.install(s.target)).stage).toBe('installing')
  expect(s.launched).toHaveLength(1)
  // 装好以后第一次打开说装好了，安装包也删掉
  const after = s.open('0.2.0')
  expect(after.state().stage).toBe('success')
  expect(readdirSync(join(root, 'updates'))).toEqual([])
  // 装到一半取消了，还是原来的版本
  await update.check(true)
})

test('安装没有做成：下次打开说没有装成，可以再装', async () => {
  const s = source()
  const update = s.open()
  await update.check(true)
  await update.idle()
  await update.prepare(s.target)
  await update.install(s.target)
  const again = s.open('0.1.0')
  expect(again.state()).toMatchObject({ stage: 'cancelled', target: s.target })
  s.state.launch = async () => Promise.reject(new Error('EACCES'))
  await again.check(true)
  await again.idle()
  await again.prepare(s.target)
  expect((await again.install(s.target)).stage).toBe('failed')
  await again.release()
  expect(s.holds.at(-1)).toBe(false)
})

test.each([
  ['旧的版本', { versionName: '0.0.9' }, 'current'],
  ['同一个版本', { versionName: '0.1.0' }, 'current'],
  ['别的应用', { appId: 'app.yuibook.desktop' }, 'invalid'],
  ['大小不对', { sizeBytes: 5 }, 'invalid'],
  ['摘要不对', { sha256: 'a'.repeat(64) }, 'invalid'],
  ['安装包名字能走到别处', { installer: '../evil.exe' }, 'invalid'],
] as const)('不收：%s', async (_, over, stage) => {
  const s = source(over as Partial<WindowsRelease>)
  const update = s.open()
  await update.check(true)
  await update.idle()
  expect(update.state().stage).toBe(stage)
  expect((await update.prepare(s.target)).stage).not.toBe('ready')
  expect((await update.install(s.target)).stage).toBe('blocked')
  expect(s.launched).toEqual([])
  expect(existsSync(join(root, 'updates')) ? readdirSync(join(root, 'updates')) : []).toEqual([])
})

test('准备好以后安装包被换掉的不运行；清单换了要重新确认；签名不对的不收', async () => {
  const s = source()
  const update = s.open()
  await update.check(true)
  await update.idle()
  await update.prepare(s.target)
  const [name = ''] = readdirSync(join(root, 'updates'))
  writeFileSync(join(root, 'updates', name), Buffer.alloc(s.installer.length))
  expect((await update.install(s.target)).stage).toBe('invalid')
  expect(s.launched).toEqual([])

  const signed = source()
  signed.state.signature = { ...signed.state.signature, thumbprint: 'CD'.repeat(20) }
  const other = signed.open()
  await other.check(true)
  await other.idle()
  expect(other.state().stage).toBe('invalid')
})

test('空间不够、断网、限流各说各的；断了以后接着下载', async () => {
  const s = source()
  s.state.free = 10
  const update = s.open()
  await update.check(true)
  await update.idle()
  expect(update.state().stage).toBe('storage')
  s.state.free = 1e12
  s.state.file = () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array(s.installer.subarray(0, 10)))
        },
        pull(c) {
          s.state.online = false
          c.error(new Error('net::ERR_NETWORK_CHANGED'))
        },
      }),
    )
  await update.check(true)
  await update.idle()
  expect(update.state()).toMatchObject({ stage: 'offline', bytes: 10 })
  s.state.online = true
  s.state.file = (range) => new Response(s.installer.subarray(Number(/\d+/.exec(range ?? 'bytes=0-')?.[0])), { status: range ? 206 : 200 })
  await update.check(true)
  await update.idle()
  expect(s.seen.at(-1)?.range).toBe('bytes=10-')
  expect(update.state().stage).toBe('ready')
  s.state.feed = () => new Response('', { status: 429, headers: { 'retry-after': '120' } })
  expect((await update.check(true)).stage).toBe('limited')
  const before = s.seen.length
  expect((await update.check(true)).stage).toBe('limited')
  expect(s.seen).toHaveLength(before)
})

test('没有 Windows 清单的发布当作没有新版；没有配置发布者的包不检查；自动检查六小时一次', async () => {
  const s = source()
  s.state.feed = () => new Response('', { status: 404 })
  const update = s.open()
  expect((await update.check(false)).stage).toBe('current')
  await update.check(false)
  expect(s.seen).toHaveLength(1)
  const none = s.open('0.1.0', { publisher: '', pinned: '' })
  expect((await none.check(true)).stage).toBe('unsupported')
  expect(s.seen).toHaveLength(1)
  vi.useFakeTimers({ now: Date.now() + 7 * 3600_000 })
  await update.check(false)
  expect(s.seen).toHaveLength(2)
  vi.useRealTimers()
})

test('自签的只认写进来的那一张证书，内容或签名被改过的不认', () => {
  const by = { publisher: '', pinned: PINNED }
  const signature = { status: 'UnknownError', thumbprint: PINNED, subject: 'CN=YuiBook' }
  expect(trusted(signature, by)).toBe(true)
  // 用户自己把证书加进了信任的名单
  expect(trusted({ ...signature, status: 'Valid' }, by)).toBe(true)
  // 换掉内容以后 Windows 报的两种，证书照样读得出来
  for (const status of ['HashMismatch', 'NotSigned']) expect(trusted({ ...signature, status }, by)).toBe(false)
  // 同名的另一张证书，系统信任也不行
  expect(trusted({ ...signature, status: 'Valid', thumbprint: 'CD'.repeat(20) }, by)).toBe(false)
  // 换证书的那一版：旧的和新的都认
  const both = { publisher: 'YuiBook, Inc.', pinned: PINNED }
  expect(trusted(signature, both)).toBe(true)
  expect(trusted({ status: 'Valid', thumbprint: 'CD'.repeat(20), subject: 'CN="YuiBook, Inc.", C=JP' }, both)).toBe(true)
  expect(trusted({ status: 'UnknownError', thumbprint: 'CD'.repeat(20), subject: 'CN="YuiBook, Inc.", C=JP' }, both)).toBe(false)
})

test('系统信任的证书只认确认过、名字完全一样的发布者', () => {
  const by = { publisher: 'YuiBook, Inc.', pinned: '' }
  const signature = { status: 'Valid', thumbprint: PINNED, subject: 'CN="YuiBook, Inc.", O=YuiBook, C=JP' }
  expect(trusted(signature, by)).toBe(true)
  expect(trusted({ ...signature, status: 'NotSigned' }, by)).toBe(false)
  expect(trusted({ ...signature, status: 'UnknownError' }, by)).toBe(false)
  expect(trusted({ ...signature, subject: 'CN=Evil, O="CN=YuiBook, Inc."' }, by)).toBe(false)
  expect(trusted(signature, { publisher: '', pinned: '' })).toBe(false)
  expect(compare('1.10.0', '1.9.9')).toBeGreaterThan(0)
  expect(windowsRelease.safeParse({ ...source().release, extra: 1 }).success).toBe(false)
})

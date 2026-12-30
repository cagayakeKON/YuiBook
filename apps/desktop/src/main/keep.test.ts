import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createSettled, readJson, writeWhole } from './disk.ts'
import { createFiles, localPath, readLaunch } from './files.ts'
import { createLeave } from './leave.ts'
import { type Cipher, openSecrets } from './secrets.ts'
import { fitBox, openSettings } from './settings.ts'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yuibook-unit-'))
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})
const at = (name: string) => join(root, name)
const cipher: Cipher = { ready: async () => true, lock: async (text) => Buffer.from(text).reverse(), open: async (data) => Buffer.from(data).reverse().toString(), settled: async () => undefined }

test('密钥按存储空间和服务分开，只说末四位；撤销断开能找回，重开还在，文件里没有明文', async () => {
  const secrets = await openSecrets(at('s'), cipher)
  await secrets.keys.save('', 'openrouter', 'guest-key-1111')
  await secrets.keys.save('s1', 'openrouter', 'mine-key-2222')
  expect(secrets.keys.tails('')).toEqual({ openrouter: '1111' })
  expect(secrets.keys.tails('s2')).toEqual({})
  expect(secrets.keys.read('s1', 'deepgram')).toBeNull()
  const before = secrets.keys.read('s1', 'openrouter')?.revision ?? 0
  const undo = await secrets.keys.remove('s1', 'openrouter')
  expect(secrets.keys.read('s1', 'openrouter')).toBeNull()
  // 记号只对原来那一把有用，也只能用一次
  await secrets.keys.restore('', 'openrouter', undo)
  expect(secrets.keys.read('s1', 'openrouter')).toBeNull()
  const again = await secrets.keys.remove('', 'openrouter')
  await secrets.keys.restore('', 'openrouter', again)
  expect(secrets.keys.read('', 'openrouter')?.value).toBe('guest-key-1111')
  await secrets.keys.save('s1', 'openrouter', 'mine-key-3333')
  // 换过密钥就是新的一版，旧的一批不会拿新密钥接着花钱
  expect(secrets.keys.read('s1', 'openrouter')?.revision).toBeGreaterThan(before)
  expect(readFileSync(at('s'), 'latin1')).not.toContain('mine-key')
  expect((await openSecrets(at('s'), cipher)).keys.tails('s1')).toEqual({ openrouter: '3333' })
})

test('登录按空间、服务器和账号分开；Cookie 能用时只留给后台，退出以后全部收回', async () => {
  const secrets = await openSecrets(at('s'), cipher)
  const [a, b] = ['https://a.test', 'https://b.test']
  const handle = secrets.sessions.issue(a, 'token-a')
  await expect(secrets.sessions.hold(b, 'me', handle)).rejects.toThrow('storage.session')
  await secrets.sessions.hold(a, 'me', handle)
  expect(secrets.sessions.find('', a)).toEqual({ account: 'me', handle })
  await expect(secrets.sessions.bind('s1', a, 'other', handle)).rejects.toThrow('storage.session')
  await secrets.sessions.bind('s1', a, 'me', handle)
  expect(secrets.sessions.value('s1', a, handle)).toBe('token-a')
  expect(secrets.sessions.value('s2', a, handle)).toBeNull()
  expect(secrets.sessions.value('s1', b, handle)).toBeNull()
  await secrets.sessions.drop(a, 's1', true)
  expect(secrets.sessions.find('s1', a)).toBeNull()
  expect(secrets.sessions.background('s1', a)?.value).toBe('token-a')
  await secrets.sessions.drop(a, 's1', false)
  expect(secrets.sessions.background('s1', a)).toBeNull()
  // 过期的记号不能再用来登记
  let time = 0
  const timed = await openSecrets(at('t'), cipher, () => time)
  const old = timed.sessions.issue(a, 'x')
  time = 11 * 60_000
  timed.sessions.issue(a, 'y')
  await expect(timed.sessions.hold(a, 'me', old)).rejects.toThrow('storage.session')
})

test('系统不能加密时不退回明文；换了 Windows 用户解不开时不覆盖，重新填写才换新的', async () => {
  const none = await openSecrets(at('none'), { ...cipher, ready: async () => false })
  expect(none.ready).toBe(false)
  await expect(none.keys.save('', 'openrouter', 'k')).rejects.toThrow('storage.encryption')
  expect(() => none.keys.tails('')).toThrow('storage.encryption')
  expect(none.sessions.find('', 'https://a.test')).toBeNull()
  expect(existsSync(at('none'))).toBe(false)

  await (await openSecrets(at('s'), cipher)).keys.save('', 'openrouter', 'old-key')
  const bytes = readFileSync(at('s'))
  const moved = await openSecrets(at('s'), { ...cipher, open: async () => Promise.reject(new Error('DPAPI')) })
  expect(() => moved.keys.tails('')).toThrow('storage.secrets')
  expect(readFileSync(at('s'))).toEqual(bytes)
  await moved.keys.save('', 'openrouter', 'new-key')
  expect(moved.keys.tails('')).toEqual({ openrouter: '-key' })
})

test('存不下就说存不下，手里的也不换；加密用的钥匙写到磁盘上以后才算存好', async () => {
  let full = true
  const secrets = await openSecrets(at('s'), {
    ...cipher,
    async settled() {
      if (full) throw Object.assign(new Error('full'), { code: 'ENOSPC' })
    },
  })
  await expect(secrets.keys.save('', 'openrouter', 'k-1234')).rejects.toThrow('full')
  expect(secrets.keys.tails('')).toEqual({})
  full = false
  await secrets.keys.save('', 'openrouter', 'k-1234')
  expect(secrets.keys.tails('')).toEqual({ openrouter: '1234' })

  const settled = createSettled(at('Local State'), 5000)
  let done = false
  const waiting = settled().then(() => {
    done = true
  })
  await new Promise((r) => setTimeout(r, 300))
  expect(done).toBe(false)
  writeFileSync(at('Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'x' } }))
  await waiting
  expect(done).toBe(true)
})

test('整个文件写好才换掉旧的，读坏了的当作没有', () => {
  writeWhole(at('a/b.json'), '{"a":1}')
  expect(readJson(at('a/b.json'))).toEqual({ a: 1 })
  writeFileSync(at('a/b.json'), '{"a":')
  expect(readJson(at('a/b.json'))).toBeNull()
  expect(readJson(at('none.json'))).toBeNull()
})

test('启动参数：只认本机文件，网址、设备路径、数据流和别的开关都不算；Unicode、空格、横线开头照收', () => {
  const cwd = 'C:\\書庫 2'
  expect(readLaunch(['C:\\a b\\雨の本.epub', 'C:\\a b\\雨の駅.PDF', '--inspect', '--yuibook=jobs', '--', '-- dash.txt'], cwd)).toEqual({ files: ['C:\\a b\\雨の本.epub', 'C:\\a b\\雨の駅.PDF', 'C:\\書庫 2\\-- dash.txt'], go: 'jobs' })
  expect(readLaunch(['--yuibook=evil', 'C:\\a.exe', 'https://evil.test/a.epub', '-x.txt'], cwd)).toEqual({ files: [], go: null })
  for (const bad of ['\\\\?\\C:\\a.txt', '\\\\.\\pipe\\a.txt', 'C:\\a.txt:stream.txt', '//server/a.txt', 'a\u0000.txt', '', `C:\\${'a'.repeat(33_000)}.txt`]) expect(localPath(bad, cwd), bad.slice(0, 20)).toBeNull()
  expect(localPath('\\\\nas\\books\\a.epub', cwd)).toBe('\\\\nas\\books\\a.epub')
})

test('选中的文件：一个一个给，记号认的是打开的那个文件，换掉路径也读不到别的；撤销以后马上作废', () => {
  const tell = vi.fn()
  const files = createFiles(tell)
  writeFileSync(at('一.txt'), 'first')
  writeFileSync(at('二.lrc'), 'second')
  writeFileSync(at('空.txt'), '')
  expect(files.add([at('一.txt'), at('二.lrc'), at('空.txt'), at('没有.epub'), at('a.exe')])).toBe(4)
  expect(tell).toHaveBeenCalledOnce()
  const one = files.next() as { handle: string; size: number; kind: string }
  expect(one).toMatchObject({ name: '一.txt', size: 5, kind: 'book' })
  expect(JSON.stringify(one)).not.toContain(root)
  renameSync(at('一.txt'), at('moved.txt'))
  writeFileSync(at('一.txt'), 'swapped')
  expect(Buffer.from(files.read(one.handle, 1, 100)).toString()).toBe('irst')
  expect(() => files.read(one.handle, 0, 100 * 1024 * 1024)).toThrow('files.handle')
  expect(() => files.read('made-up', 0, 1)).toThrow('files.handle')
  expect(files.next()).toMatchObject({ kind: 'lyrics' })
  expect(files.next()).toEqual({ error: 'unreadable', name: '空.txt' })
  expect(files.next()).toEqual({ error: 'unreadable', name: '没有.epub' })
  expect(files.next()).toBeNull()
  files.revoke()
  expect(files.opened()).toBe(0)
  expect(() => files.read(one.handle, 0, 1)).toThrow('files.handle')
})

test('窗口位置：屏幕拔掉、变小、缩放变了都挪回看得见的地方；设置读坏了用默认的', () => {
  const [main, right] = [
    { x: 0, y: 0, width: 1920, height: 1040 },
    { x: 1920, y: 0, width: 2560, height: 1400 },
  ]
  const least = { width: 360, height: 480 }
  const first = { width: 1280, height: 860 }
  const saved = { x: 2200, y: 100, width: 1500, height: 1200 }
  expect(fitBox(saved, [main, right], least, first)).toEqual(saved)
  const back = fitBox(saved, [main], least, first)
  expect(back.x >= 0 && back.x + back.width <= 1920 && back.y >= 0 && back.y + back.height <= 1040).toBe(true)
  expect(fitBox(null, [main], least, first)).toEqual({ x: 320, y: 90, width: 1280, height: 860 })
  expect(fitBox({ x: 10, y: 10, width: 10, height: 10 }, [main], least, first)).toMatchObject(least)
  writeFileSync(at('d.json'), '{"window":{"box":1},"lookup":{"on":"x"},"notifications":false}')
  const settings = openSettings(at('d.json'))
  expect(settings.get()).toMatchObject({ window: null, lookup: { on: false, keys: 'Ctrl+Alt+K' }, notifications: false })
  settings.set({ hidden: true })
  expect(openSettings(at('d.json')).get().hidden).toBe(true)
})

test('退出：先停收，等界面存好再走；存不了就问，留下时放开；界面没有了就不等；过期的回答不算', async () => {
  vi.useFakeTimers()
  let alive = true
  let stayAnswer = false
  const steps: string[] = []
  let id = ''
  const leave = createLeave({
    alive: () => alive,
    ask: (r) => {
      id = r.id
      steps.push('ask')
    },
    stay: () => steps.push('stay'),
    hold: async (on) => void steps.push(`hold ${on}`),
    confirm: async () => {
      steps.push('confirm')
      return stayAnswer
    },
    finish: async () => void steps.push('finish'),
    leave: () => steps.push('leave'),
    patience: 1000,
  })
  const first = leave.quit()
  await vi.advanceTimersByTimeAsync(0)
  expect(await leave.quit()).toBe(false)
  leave.answer('old', true)
  expect(leave.leaving()).toBe(false)
  leave.answer(id, false)
  expect(await first).toBe(false)
  expect(steps).toEqual(['hold true', 'ask', 'confirm', 'hold false', 'stay'])
  steps.length = 0
  // 界面一直不回答，也照样问
  stayAnswer = true
  const second = leave.quit()
  await vi.advanceTimersByTimeAsync(1001)
  expect(await second).toBe(true)
  expect(steps).toEqual(['hold true', 'ask', 'confirm', 'finish', 'leave'])
  expect(await leave.quit()).toBe(false)
  alive = false
})

import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { diagnostics } from '../diagnostics.ts'
import { createVault } from '../platform/web/vault.ts'
import { deepgram, recognize } from './deepgram/index.ts'
import { type Checked, keyed, keyStatus } from './keys.ts'
import { decide } from './openrouter/decide.ts'
import { openrouter } from './openrouter/index.ts'

const KEY = 'sk-or-v1-abcdef123456'
let n = 0
const newVault = () => createVault(`vault-${++n}`)
/** 只回答一次的对方，记下收到了什么 */
function answer(status: number, body: unknown = {}) {
  const asked: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    asked.push({ url, init })
    return new Response(JSON.stringify(body), { status })
  })
  return asked
}
afterEach(() => vi.unstubAllGlobals())
test('引擎异常 收费的识别响应损坏不能误判为服务忙', async () => {
  answer(400)
  await deepgram.connect(KEY)
  const asked = answer(200, { results: null })
  const result = recognize(new Blob(['a']), 'model', { code: 'ja', tidy: false }, () => true)
  await expect(result).rejects.toThrow('ai.response')
  expect(asked).toHaveLength(1)
  await deepgram.disconnect()
})
test('引擎异常 收费的裁决响应不可读不能误判为服务忙', async () => {
  answer(200, { data: { usage: 0 } })
  await openrouter.connect(KEY)
  const request = vi.fn(async () => new Response('not JSON'))
  vi.stubGlobal('fetch', request)
  await expect(decide({ state: {}, instructions: '判定', choices: { yes: '是' } }, () => true)).rejects.toThrow('ai.response')
  expect(request).toHaveBeenCalledOnce()
  await openrouter.disconnect()
})

test('引擎异常 模型接口返回坏 JSON 只记响应错误不泄露正文或密钥', async () => {
  diagnostics.open('')
  vi.stubGlobal('fetch', async () => new Response('private-message'))
  expect(await openrouter.connect(KEY)).toBe('busy')
  expect(diagnostics.export().match(/ai\.response/g)).toHaveLength(1)
  expect(diagnostics.export()).not.toContain(KEY)
  expect(diagnostics.export()).not.toContain('private-message')
  expect(diagnostics.notices.getState()).toEqual([])
})
test('引擎异常 密钥保存失败有原位反馈且日志不含密钥', async () => {
  diagnostics.open('')
  const vault = newVault()
  vi.spyOn(vault, 'save').mockRejectedValueOnce(new Error(KEY))
  const api = keyed('openrouter', async () => ({ usage: null }), vault)
  expect(await api.connect(KEY)).toBe('storage')
  expect(api.connection.getState().state).not.toBe('on')
  expect(diagnostics.export().match(/keys\.failed/g)).toHaveLength(1)
  expect(diagnostics.export()).not.toContain(KEY)
  expect(diagnostics.notices.getState()).toEqual([])
})

describe('存密钥', () => {
  test('存进去能取回来，删掉就没有了', async () => {
    const vault = newVault()
    expect(await vault.read('openrouter')).toBeNull()
    await vault.save('openrouter', KEY)
    await vault.save('deepgram', 'dg-9876')
    expect(await vault.read('openrouter')).toBe(KEY)
    expect(await vault.tails()).toEqual({ openrouter: '3456', deepgram: '9876' })
    await vault.remove('openrouter')
    expect(await vault.read('openrouter')).toBeNull()
    expect(await vault.tails()).toEqual({ deepgram: '9876' })
  })
  test('数据库里看不到密钥，加密的钥匙也取不出来', async () => {
    const vault = newVault()
    await vault.save('openrouter', KEY)
    const db = await new Promise<IDBDatabase>((done) => {
      const r = indexedDB.open(`vault-${n}`)
      r.onsuccess = () => done(r.result)
    })
    const all = (store: string) =>
      new Promise<unknown[]>((done) => {
        const r = db.transaction(store).objectStore(store).getAll()
        r.onsuccess = () => done(r.result)
      })
    const [saved] = (await all('keys')) as { data: ArrayBuffer; tail: string }[]
    expect(new TextDecoder().decode(saved?.data)).not.toContain('abcdef')
    expect(saved?.tail).toBe('3456')
    const [lock] = (await all('locks')) as CryptoKey[]
    if (lock instanceof CryptoKey) await expect(crypto.subtle.exportKey('raw', lock)).rejects.toThrow()
  })
  test('两个标签页同时存第一把，两把都打得开', async () => {
    const [a, b] = [createVault(`vault-${++n}`), createVault(`vault-${n}`)]
    await Promise.all([a.save('openrouter', KEY), b.save('deepgram', 'dg-9876')])
    expect(await b.read('openrouter')).toBe(KEY)
    expect(await a.read('deepgram')).toBe('dg-9876')
  })
})

describe('连接', () => {
  test('取消、修改输入和后发先至的验证不会保存旧密钥或广播恢复', async () => {
    const vault = newVault()
    const old = Promise.withResolvers<Checked>()
    const api = keyed('openrouter', (s) => (s === 'old' ? old.promise : Promise.resolve({ usage: null })), vault)
    await api.look()
    const saved = vi.spyOn(vault, 'save')
    const changes = vi.fn()
    api.connection.subscribe(changes)
    const first = new AbortController()
    const saving = vi.fn()
    const cancelled = api.connect('old', { signal: first.signal, saving })
    first.abort()
    const stale = api.connect('old')
    await api.connect('new')
    old.resolve({ usage: null })
    await Promise.all([cancelled, stale])
    expect(saving).not.toHaveBeenCalled()
    expect(saved).toHaveBeenCalledExactlyOnceWith('openrouter', 'new')
    expect(changes).toHaveBeenCalledOnce()
    expect(await api.secret()).toBe('new')
  })
  test('页面离开后才成功的验证不保存，重开仍未填写', async () => {
    const vault = newVault()
    const task = Promise.withResolvers<Checked>()
    const api = keyed('deepgram', () => task.promise, vault)
    await api.look()
    const abort = new AbortController()
    const pending = api.connect('cancelled', { signal: abort.signal, saving: vi.fn() })
    abort.abort()
    task.resolve({ usage: null })
    await pending
    await api.refresh()
    expect(keyStatus(api.connection.getState())).toBe('none')
    expect(await api.secret()).toBeNull()
  })
  const service = (answers: Checked[]) => {
    const vault = newVault()
    const seen: string[] = []
    const make = () =>
      keyed(
        'openrouter',
        async (secret) => {
          seen.push(secret)
          return answers.shift() ?? { problem: 'offline' }
        },
        vault,
      )
    return { vault, seen, make }
  }
  test('对方认识才存；前后的空格去掉', async () => {
    const { vault, seen, make } = service([{ problem: 'unknown' }, { usage: { used: 1, limit: 10 } }])
    const it = make()
    expect(await it.connect('wrong')).toBe('unknown')
    expect(await vault.tails()).toEqual({})
    expect(await it.connect(`  ${KEY}\n`)).toBeNull()
    expect(seen).toEqual(['wrong', KEY])
    expect(it.connection.getState()).toEqual({ state: 'on', tail: '3456', usage: { used: 1, limit: 10 }, problem: null })
    expect(await it.secret()).toBe(KEY)
  })
  test('不像密钥的不发出去', async () => {
    const { seen, make } = service([])
    const it = make()
    for (const typed of ['', '  ', '我的密钥', 'sk or v1']) expect(await it.connect(typed)).toBe('unknown')
    expect(seen).toEqual([])
  })
  test('再打开时还连着；没有网也还连着，只是说一声', async () => {
    const { make } = service([{ usage: null }, { problem: 'offline' }, { problem: 'unknown' }, { usage: { used: 2, limit: null } }])
    await make().connect(KEY)
    const it = make()
    expect(it.connection.getState().state).toBe('loading')
    await it.look()
    expect(keyStatus(it.connection.getState())).toBe('pending')
    await it.refresh()
    expect(keyStatus(it.connection.getState())).toBe('pending')
    expect(it.connection.getState()).toMatchObject({ state: 'on', tail: '3456', problem: 'offline' })
    await it.refresh()
    expect(keyStatus(it.connection.getState())).toBe('replace')
    expect(it.connection.getState()).toMatchObject({ state: 'on', problem: 'unknown' })
    await it.refresh()
    expect(it.connection.getState()).toMatchObject({ state: 'on', usage: { used: 2, limit: null }, problem: null })
  })
  test('刚打开时只看存了没有，不问对方；已经问到的不会被盖掉', async () => {
    const { seen, make } = service([{ usage: null }, { usage: { used: 2, limit: null } }])
    const empty = make()
    await empty.look()
    expect(empty.connection.getState().state).toBe('none')
    await empty.connect(KEY)
    const it = make()
    await it.look()
    expect(it.connection.getState()).toMatchObject({ state: 'on', tail: '3456', usage: null })
    expect(seen).toHaveLength(1)
    await it.refresh()
    await it.look()
    expect(it.connection.getState()).toMatchObject({ state: 'on', usage: { used: 2, limit: null } })
  })
  test('手机设置只首次验证，进入服务密钥时复查，切页不重复在途请求', async () => {
    const vault = newVault()
    await vault.save('openrouter', KEY)
    const check = vi.fn(async (): Promise<Checked> => ({ problem: 'offline' }))
    const it = keyed('openrouter', check, vault)
    await it.look()
    await Promise.all([it.refresh('initial'), it.refresh('initial'), it.refresh('keys')])
    await it.refresh('initial')
    expect(check).toHaveBeenCalledTimes(1)
    check.mockResolvedValue({ usage: null })
    await it.refresh('keys')
    await it.refresh('initial')
    await it.refresh('initial')
    expect(check).toHaveBeenCalledTimes(2)
    await it.refresh('keys')
    expect(check).toHaveBeenCalledTimes(3)
  })
  test('断开以后，这台设备上不留', async () => {
    const { vault, make } = service([{ usage: null }])
    const it = make()
    await it.connect(KEY)
    await it.disconnect()
    expect(await vault.read('openrouter')).toBeNull()
    expect(it.connection.getState()).toMatchObject({ state: 'none', tail: '' })
    await it.refresh()
    expect(it.connection.getState().state).toBe('none')
  })
  test('断开可以撤销，不用再粘贴一遍', async () => {
    const { make } = service([{ usage: null }, { usage: { used: 3, limit: 5 } }])
    const it = make()
    await it.connect(KEY)
    const undo = await it.disconnect()
    await undo()
    expect(await it.secret()).toBe(KEY)
    expect(it.connection.getState()).toMatchObject({ state: 'on', tail: '3456', usage: { used: 3, limit: 5 } })
  })
  test('一个标签页断开，另一个也跟着断开', async () => {
    const { make } = service([{ usage: null }, { usage: null }, { usage: null }])
    const [a, b] = [make(), make()]
    await a.connect(KEY)
    await vi.waitFor(() => expect(b.connection.getState().state).toBe('on'))
    await a.disconnect()
    await vi.waitFor(() => expect(b.connection.getState().state).toBe('none'))
  })
})

describe('两个服务各自怎么问', () => {
  test('OpenRouter：用了多少按这一期算；没有上限的也认得', async () => {
    const asked = answer(200, { data: { label: 'x', usage: 25, limit: 10, limit_remaining: 8.68 } })
    expect(await openrouter.connect(KEY)).toBeNull()
    expect(openrouter.connection.getState().usage?.used).toBeCloseTo(1.32)
    expect(asked[0]?.url).toBe('https://openrouter.ai/api/v1/key')
    expect(asked[0]?.init).toMatchObject({ headers: { Authorization: `Bearer ${KEY}` }, credentials: 'omit', referrerPolicy: 'no-referrer' })
    answer(200, { data: { usage: 25, limit: null, limit_remaining: null, usage_monthly: 7 } })
    await openrouter.refresh()
    expect(openrouter.connection.getState().usage).toEqual({ used: 25, limit: null, month: 7 })
    await openrouter.disconnect()
  })
  test('Deepgram：不用真的录音就知道对不对，并要求不拿去改进模型', async () => {
    const asked = answer(401)
    expect(await deepgram.connect('dg-1')).toBe('unknown')
    expect(asked[0]?.url).toContain('mip_opt_out=true')
    // 空的录音。Electron 读不了空的 Blob，所以写成空字符串，发出去是一样的
    expect(asked[0]?.init.body).toBe('')
    answer(400, { err_code: 'Bad Request' })
    expect(await deepgram.connect('dg-1234')).toBeNull()
    expect(deepgram.connection.getState()).toMatchObject({ state: 'on', tail: '1234', usage: null })
    await deepgram.disconnect()
  })
  test('对方太忙、没有网、回答看不懂，都不当成密钥不对', async () => {
    for (const status of [429, 500, 503]) {
      answer(status)
      expect(await openrouter.connect(KEY)).toBe('busy')
      expect(await deepgram.connect(KEY)).toBe('busy')
    }
    answer(200, { hello: 1 })
    expect(await openrouter.connect(KEY)).toBe('busy')
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await openrouter.connect(KEY)).toBe('offline')
    expect(openrouter.connection.getState().state).not.toBe('on')
  })
})
test('设置能查询连接状态，不能从服务接口读出密钥', () => {
  expect(openrouter).not.toHaveProperty('secret')
  expect(deepgram).not.toHaveProperty('secret')
})

test('无法打开密钥库有明确原因。移除失败必须保留连接状态并阻断后续请求', async () => {
  const vault = newVault()
  const it = keyed('openrouter', async () => ({ usage: null }), vault)
  const read = vi.spyOn(vault, 'tails').mockRejectedValueOnce(Error('blocked'))
  await it.look()
  expect(it.connection.getState().problem).toBe('storage')
  read.mockRestore()
  await it.connect(KEY)
  vi.spyOn(vault, 'remove').mockRejectedValueOnce(Error('blocked'))
  await expect(it.disconnect()).rejects.toThrow()
  expect(it.connection.getState()).toMatchObject({ state: 'on', problem: 'storage' })
  expect(await it.secret()).toBeNull()
  await it.disconnect()
  expect(await vault.read('openrouter')).toBeNull()
})

import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, test, vi } from 'vitest'
import { claim, enter, readSpaces } from './space.ts'

test('映射丢失、损坏或回退时，先修复再重新打开，绝不把已有账号转给别人', async () => {
  let text: string | null = null
  vi.stubGlobal('localStorage', {
    getItem: () => text,
    setItem: (_: string, v: string) => {
      text = v
    },
  })
  try {
    const { verifySpace, changeSpace } = await import('./space.ts')
    await verifySpace()
    await changeSpace((s) => claim(s, { id: 'a', email: 'a@test.com' }))
    const mine = text
    for (const bad of [null, '{', JSON.stringify(enter(readSpaces(null), { id: 'b', email: 'b@test.com' }))]) {
      text = bad
      await expect(changeSpace((s) => enter(s, null))).rejects.toThrow()
      await expect(verifySpace()).rejects.toThrow('space.restored')
      expect(text).toEqual(mine)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

test('旧版同步库还在、归属映射却不在时，首次升级也不能把原库交给新账号', async () => {
  vi.resetModules()
  await Dexie.delete('yuibook.registry')
  const old = new Dexie('yuibook-sync')
  old.version(1).stores({ bases: 'key' })
  await old.open()
  old.close()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  try {
    const { verifySpace, changeSpace } = await import('./space.ts')
    await expect(verifySpace()).rejects.toThrow('space.invalid')
    await expect(changeSpace((s) => claim(s, { id: 'b', email: 'b@test.com' }))).rejects.toThrow('space.invalid')
  } finally {
    vi.unstubAllGlobals()
    await Dexie.delete('yuibook-sync')
  }
})
test('归属已写入数据库但页面索引写入失败，必须停止使用原空间，重开时可恢复', async () => {
  vi.resetModules()
  await Dexie.delete('yuibook.registry')
  let value: string | null = null
  const setItem = vi
    .fn((_: string, v: string) => {
      value = v
    })
    .mockImplementationOnce(() => {
      throw Error('quota')
    })
  vi.stubGlobal('localStorage', { getItem: () => value, setItem })
  try {
    const { verifySpace, changeSpace, movedElsewhere } = await import('./space.ts')
    await verifySpace()
    await expect(changeSpace((s) => claim(s, { id: 'a', email: 'a@test.com' }))).rejects.toThrow('space.changed')
    expect(movedElsewhere()).toBe(true)
    await expect(verifySpace()).rejects.toThrow('space.restored')
    expect(readSpaces(value).all[0]?.account).toBe('a')
  } finally {
    vi.unstubAllGlobals()
  }
})

test.each(['yuibook-sync-s1', 'yuibook-content-s1', 'yuibook-vault-s2'])('旧版有单独的账号库 %s，遗漏它的映射不能复用后缀', async (name) => {
  vi.resetModules()
  await Dexie.delete('yuibook.registry')
  const old = new Dexie(name)
  old.version(1).stores({ data: 'id' })
  await old.open()
  old.close()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
  try {
    const { verifySpace } = await import('./space.ts')
    await expect(verifySpace()).rejects.toThrow('space.invalid')
  } finally {
    vi.unstubAllGlobals()
    await Dexie.delete(name)
  }
})

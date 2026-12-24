import 'fake-indexeddb/auto'
import { resolveObjectURL } from 'node:buffer'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { readSample } from '../testing/shelf.ts'
import { allFavorites, contentStore, dataStore, getData, removeFavorites, run } from './index.ts'
import { originalOf, startData } from './start.ts'

/** 示例书从应用里读，测试里换成读文件。没有的文件照样是 404 */
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const data = await readSample(url.replace('/samples/', '')).catch(() => null)
    return new Response(JSON.stringify(data), { status: data ? 200 : 404 })
  })
  await startData('ipad')
})
describe('第一次打开', () => {
  test('有六本书和一些示例收藏', () => {
    expect(getData().library.books).toHaveLength(6)
    const favorites = allFavorites(getData())
    expect(favorites.length).toBeGreaterThan(20)
    expect(favorites.every((f) => f.record.sample)).toBe(true)
    // 示例收藏都要对得上书里的位置，不然点了去不到原文
    expect(favorites.filter((f) => !f.place)).toEqual([])
  })
  test('第一次还没有存完就离开了：下次打开补上没有的，删掉的不补', async () => {
    const before = allFavorites(getData()).length
    const [gone] = allFavorites(getData())
    run(removeFavorites({ ids: [gone?.id ?? ''] }))
    await dataStore.settled()
    // 标签当作没有存进去过
    const raw = await new Promise<IDBDatabase>((done) => {
      const r = indexedDB.open('rxdb-dexie-yuibook--0--tags')
      r.onsuccess = () => done(r.result)
    })
    await new Promise((done) => {
      const t = raw.transaction([...raw.objectStoreNames], 'readwrite')
      for (const name of raw.objectStoreNames) if (name === 'docs') t.objectStore(name).clear()
      t.oncomplete = done
    })
    raw.close()
    expect(getData().records.tags.size).toBeGreaterThan(0)
    await startData('ipad')
    await dataStore.settled()
    expect(getData().records.tags.size).toBeGreaterThan(0)
    expect(allFavorites(getData())).toHaveLength(before - 1)
  })
  test('知道示例书原来的样子，自己导入的没有', async () => {
    expect((await originalOf('yume'))?.title).toBe('夢十夜')
    expect(await originalOf('nope')).toBeNull()
  })
})

describe('存录音', () => {
  test('浏览器存不了 Blob 时（Safari 无痕窗口），换一种办法存，还是取得出来', async () => {
    // 别的库也在用同一个假数据库，只让存 Blob 的那一次失败
    const real = globalThis.structuredClone
    const clone = vi.spyOn(globalThis, 'structuredClone').mockImplementation((value, options) => {
      if ((value as { data?: unknown } | null)?.data instanceof Blob) throw new DOMException('Error preparing Blob/File data', 'UnknownError')
      return real(value, options)
    })
    await contentStore.putFile('books/mine/audio/a', new Blob(['声音'], { type: 'audio/mpeg' }))
    expect(clone.mock.results.filter((r) => r.type === 'throw')).toHaveLength(1)
    clone.mockRestore()
    const url = (await contentStore.audioUrl({ id: 'mine', sample: false }, 'audio/a')) ?? ''
    const saved = resolveObjectURL(url)
    expect(await saved?.text()).toBe('声音')
    expect(saved?.type).toBe('audio/mpeg')
  })
  test('录音的地址：自带的直接用，自己的从本机取，找不到就是 null', async () => {
    expect(await contentStore.audioUrl({ id: 'yume', sample: true }, 'audio.mp3')).toBe('/samples/yume/audio.mp3')
    expect(await contentStore.audioUrl({ id: 'mine', sample: false }, 'audio/none')).toBeNull()
    expect(await contentStore.audioUrl({ id: 'mine', sample: false }, 'x.mp3')).toBeNull()
  })
})

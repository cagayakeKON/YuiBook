import { afterEach, expect, test, vi } from 'vitest'
import { createRecordingUrls } from './recordings.ts'

afterEach(() => vi.restoreAllMocks())
test('本地录音直接切片读取，换书时随对象地址释放引用', async () => {
  const urls = createRecordingUrls(() => undefined)
  const audio = new Blob(['local audio'])
  const url = await urls.get('book', async () => urls.localUrl(audio))
  expect(urls.blob(String(url))).toBe(audio)
  await urls.get('next', async () => null)
  expect(urls.blob(String(url))).toBeUndefined()
})

test('播放云端录音期间下载完成，停下再播时应读取本机地址', async () => {
  let active: string | undefined = 'book'
  const urls = createRecordingUrls(() => active)
  await urls.get('book', async () => '/api/listen')
  urls.refresh()
  expect(urls.get('book', async () => 'wrong')).toBe('/api/listen')
  active = undefined
  expect(await urls.get('book', async () => 'blob:local')).toBe('blob:local')
})
test('下载快于地址查询时，迟到的云端地址也不能留给下一次播放', async () => {
  const urls = createRecordingUrls(() => undefined)
  const pending = Promise.withResolvers<string>()
  const old = urls.get('book', () => pending.promise)
  urls.refresh()
  pending.resolve('/api/listen')
  expect(await old).toBe('/api/listen')
  expect(await urls.get('book', async () => 'blob:local')).toBe('blob:local')
})

test('失败的地址清掉，下次播放重新取。取到的可以同步使用', async () => {
  const urls = createRecordingUrls(() => undefined)
  await expect(
    urls.get('a', async () => {
      throw new Error('disk')
    }),
  ).rejects.toThrow('disk')
  const load = vi.fn(async () => 'blob:a')
  expect(await urls.get('a', load)).toBe('blob:a')
  expect(urls.get('a', load)).toBe('blob:a')
  expect(load).toHaveBeenCalledTimes(1)
})

test('只保留当前播放和最近准备的录音。过期才返回的地址也要释放', async () => {
  const drop = vi.spyOn(URL, 'revokeObjectURL')
  let active: string | undefined = 'a'
  const urls = createRecordingUrls(() => active)
  await urls.get('a', async () => 'blob:a')
  const late = Promise.withResolvers<string>()
  const first = urls.get('b', () => late.promise)
  expect(urls.get('b', async () => 'wrong')).toBe(first)
  await urls.get('c', async () => 'blob:c')
  late.resolve('blob:b')
  await first
  expect(drop.mock.calls).toEqual([['blob:b']])
  active = undefined
  await urls.get('d', async () => '/api/remote')
  expect(drop.mock.calls).toEqual([['blob:b'], ['blob:a'], ['blob:c']])
  urls.refresh()
  expect(await urls.get('d', async () => 'blob:d')).toBe('blob:d')
  expect(drop).toHaveBeenCalledTimes(3)
  urls.prune((key) => key === 'd')
  expect(drop).toHaveBeenLastCalledWith('blob:d')
})

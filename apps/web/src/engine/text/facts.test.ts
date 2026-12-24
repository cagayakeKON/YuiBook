import { gzipSync } from 'fflate'
import { afterEach, expect, test, vi } from 'vitest'
import { loadWordTable, useWordTables } from './facts.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
test('没有读成的过一会儿再试，读成以后不再读', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const table = gzipSync(new TextEncoder().encode('\n女\tおんな\tn3\n'))
  const get = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockImplementation(async () => new Response(table))
  vi.stubGlobal('fetch', get)

  await loadWordTable('ja')
  await loadWordTable('ja')
  expect(get).toHaveBeenCalledTimes(1)
  expect(useWordTables.getState().ja).toBeUndefined()

  vi.advanceTimersByTime(61_000)
  await Promise.all([loadWordTable('ja'), loadWordTable('ja')])
  await loadWordTable('ja')
  expect(get).toHaveBeenCalledTimes(2)
  expect(useWordTables.getState().ja?.find('女')).toEqual([{ reading: 'おんな', kinds: 'n3' }])
  // 只读这本书的语言的，别的语言用到时再读
  expect(get.mock.calls.flat()).toEqual(['/words/ja.bin', '/words/ja.bin'])
})

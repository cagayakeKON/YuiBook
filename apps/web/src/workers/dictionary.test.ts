import { afterEach, expect, test, vi } from 'vitest'
import { dictionary } from './dictionary.ts'

vi.mock('lindera-wasm', () => ({ default: async () => undefined }))
afterEach(() => vi.unstubAllGlobals())

test('引擎异常 词典下载异常只返回词典错误码且下次可以重开', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('private-detail'))
  vi.stubGlobal('fetch', fetch)
  await expect(dictionary()).rejects.toThrow('import.dictionary')
  await expect(dictionary()).rejects.toThrow('import.dictionary')
  expect(fetch).toHaveBeenCalledTimes(2)
})

import { FlateErrorCode, inflateSync, zipSync } from 'fflate'
import { afterEach, expect, test, vi } from 'vitest'
import { decodeMarkup } from './markup.ts'
import { pictureInfo } from './picture.ts'
import { fakePng } from './testing/make.ts'
import { decodeText } from './txt.ts'
import { openZip, resolve } from './zip.ts'

vi.mock('fflate', async (original) => {
  const library = await original<typeof import('fflate')>()
  return { ...library, inflateSync: vi.fn(library.inflateSync) }
})

const failure = () => {
  throw new Error('unexpected failure')
}
const book = () => zipSync({ 'a.txt': new Uint8Array(1024) })
afterEach(() => {
  vi.restoreAllMocks()
})

test('TXT 只在编码不匹配时切换，保留其他解码故障', () => {
  const bytes = new Uint8Array([0x82, 0xa0])
  expect(decodeText(bytes)).toBe('あ')
  vi.spyOn(TextDecoder.prototype, 'decode').mockImplementationOnce(failure)
  expect(() => decodeText(bytes)).toThrow('unexpected failure')
})

test('比较旧编码时不把意外故障当成不支持这种编码', () => {
  vi.spyOn(TextDecoder.prototype, 'decode')
    .mockImplementationOnce(() => {
      throw new TypeError('invalid bytes')
    })
    .mockImplementationOnce(failure)
  expect(() => decodeText(new Uint8Array([0x82, 0xa0]))).toThrow('unexpected failure')
})

test('网页声明未知编码时允许回退，其他解码故障不重试', () => {
  const text = '<meta charset="unknown">春'
  const bytes = new TextEncoder().encode(text)
  expect(decodeMarkup(bytes)).toBe(text)
  vi.spyOn(TextDecoder.prototype, 'decode')
    .mockImplementationOnce(() => '<meta charset="utf-8">')
    .mockImplementationOnce(failure)
  expect(() => decodeMarkup(bytes)).toThrow('unexpected failure')
})

test('包内文件名读取故障不冒充旧日语编码', () => {
  const bytes = book()
  vi.spyOn(TextDecoder.prototype, 'decode').mockImplementationOnce(failure)
  expect(() => openZip(bytes)).toThrow('unexpected failure')
})

test('图片头截断可以略过，意外读取故障继续抛出', () => {
  const png = fakePng(10, 20)
  expect(pictureInfo(png.slice(0, 20))).toBeNull()
  expect(pictureInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 0]))).toBeNull()
  expect(pictureInfo(new TextEncoder().encode('GIF89a'))).toBeNull()
  for (const format of ['VP8X', 'VP8L', 'VP8 ']) expect(pictureInfo(new TextEncoder().encode(`RIFF....WEBP${format}`))).toBeNull()
  vi.spyOn(DataView.prototype, 'getUint32').mockImplementationOnce(failure)
  expect(() => pictureInfo(png)).toThrow('unexpected failure')
})

test('只忽略损坏的压缩内容，运行故障继续抛出', () => {
  const zip = openZip(book())
  expect(zip.read('a.txt')).toHaveLength(1024)
  vi.mocked(inflateSync)
    .mockImplementationOnce(() => {
      throw Object.assign(new Error('corrupt data'), { code: FlateErrorCode.InvalidDistance })
    })
    .mockImplementationOnce(failure)
  expect(zip.read('a.txt')).toBeNull()
  expect(() => zip.read('a.txt')).toThrow('unexpected failure')
})

test('地址只在百分号转义损坏时保留原样', () => {
  expect(resolve('a', '50%#%')).toEqual({ path: '50%', id: '%' })
  vi.spyOn(globalThis, 'decodeURIComponent').mockImplementationOnce(failure)
  expect(() => resolve('a', 'b')).toThrow('unexpected failure')
})

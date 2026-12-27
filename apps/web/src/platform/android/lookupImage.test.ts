import { afterEach, expect, test, vi } from 'vitest'
import { pickNativeLookupImage } from './bridge.ts'

const origin = 'https://localhost'
const image = 'content://media/picker/0/item/1'
const local = `${origin}/_capacitor_content_/media/picker/0/item/1`
function setup(uri?: string, src = local) {
  const pickLookupImage = vi.fn(async () => ({ uri }))
  const convertFileSrc = vi.fn(() => src)
  const fetch = vi.fn(async () => new Response('photo', { headers: { 'content-type': 'image/png' } }))
  vi.stubGlobal('window', { Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true, Plugins: { YuiBook: { pickLookupImage } }, convertFileSrc } })
  vi.stubGlobal('location', { origin })
  vi.stubGlobal('fetch', fetch)
  return { pickLookupImage, convertFileSrc, fetch }
}
afterEach(() => {
  vi.unstubAllGlobals()
})
test('调用一次原生选择器，经由当前应用读取所选图片', async () => {
  const { pickLookupImage, convertFileSrc, fetch } = setup(image)
  const selected = await pickNativeLookupImage()
  expect(pickLookupImage).toHaveBeenCalledOnce()
  expect(convertFileSrc).toHaveBeenCalledWith(image)
  expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ href: local }), { cache: 'no-store', credentials: 'omit', redirect: 'error' })
  expect(selected?.type).toBe('image/png')
  expect(await selected?.text()).toBe('photo')
})
test('系统取消时不读取任何资源', async () => {
  const { fetch, convertFileSrc } = setup()
  expect(await pickNativeLookupImage()).toBeNull()
  expect(convertFileSrc).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})
test.each([
  ['file:///sdcard/book', local],
  [image, 'https://example.com/_capacitor_content_/x'],
  [image, `${origin}/index.html`],
])('拒绝无效图片来源 %s %s', async (uri, src) => {
  const { fetch } = setup(uri, src)
  await expect(pickNativeLookupImage()).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
})

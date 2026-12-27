import { afterEach, expect, test, vi } from 'vitest'
import { shouldFocus } from './files.ts'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('启动不到半秒也不能把触屏误判为刚按过键，鼠标设备仍然自动聚焦', () => {
  vi.spyOn(performance, 'now').mockReturnValue(100)
  const media = vi.fn(() => ({ matches: false }))
  vi.stubGlobal('matchMedia', media)
  expect(shouldFocus()).toBe(false)
  media.mockReturnValue({ matches: true })
  expect(shouldFocus()).toBe(true)
})

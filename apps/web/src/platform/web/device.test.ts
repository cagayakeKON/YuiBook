import { expect, test } from 'vitest'
import { deviceKind } from './device.ts'

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'

test('认得出是什么设备。iPad 说自己是 Mac，但能多点触摸', () => {
  const kind = (userAgent: string, maxTouchPoints = 0) => deviceKind({ userAgent, maxTouchPoints })
  expect(kind(MAC, 5)).toBe('ipad')
  expect(kind(MAC)).toBe('mac')
  expect(kind('Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X)', 5)).toBe('ipad')
  expect(kind('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe('iphone')
  expect(kind('Mozilla/5.0 (Linux; Android 16; Pixel 7)', 5)).toBe('android')
  expect(kind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10)).toBe('windows')
  expect(kind('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
  expect(kind('something')).toBe('other')
})

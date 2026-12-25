import { expect, test } from 'vitest'
import { isPhoneDevice } from './device.ts'

test('仅识别 iPhone 与手机端 Android，排除 iPad、平板与窄窗桌面', () => {
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.8219.4 Mobile Safari/537.36', maxTouchPoints: 5 })).toBe(true)
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', maxTouchPoints: 5 })).toBe(true)
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/161.0.0.0 Safari/537.36', maxTouchPoints: 5 })).toBe(false)
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15', maxTouchPoints: 5 })).toBe(false)
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', maxTouchPoints: 5 })).toBe(false)
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36', maxTouchPoints: 10 })).toBe(false)
  expect(isPhoneDevice({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', maxTouchPoints: 0 })).toBe(false)
})

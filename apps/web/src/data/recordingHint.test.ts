import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

test('每个账号、每本书、每份录音各提醒一次，重开和撤销替换后也记得', async () => {
  const saved = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) })
  const { firstRecordingHint } = await import('./recordingHint.ts')
  expect(firstRecordingHint('a', 'one')).toBe(true)
  expect(firstRecordingHint('a', 'one')).toBe(false)
  expect(firstRecordingHint('b', 'one')).toBe(true)
  expect(firstRecordingHint('a', 'two')).toBe(true)
  vi.resetModules()
  expect((await import('./recordingHint.ts')).firstRecordingHint('a', 'one')).toBe(false)
  saved.set(
    'yuibook.spaces',
    JSON.stringify({
      now: 's1',
      all: [
        { key: '', account: null },
        { key: 's1', account: 'other' },
      ],
      next: 2,
    }),
  )
  vi.resetModules()
  expect((await import('./recordingHint.ts')).firstRecordingHint('a', 'one')).toBe(true)
})

test('本机存不下提示标记时，同一次打开应用也只提示一次', async () => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: () => {
      throw new Error('full')
    },
  })
  const { firstRecordingHint } = await import('./recordingHint.ts')
  expect(firstRecordingHint('a', 'one')).toBe(true)
  expect(firstRecordingHint('a', 'one')).toBe(false)
})

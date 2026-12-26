import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const local = new Map<string, string>()
let broken = false
beforeEach(() => {
  local.clear()
  broken = false
  vi.resetModules()
  vi.stubGlobal('localStorage', {
    getItem(k: string) {
      if (broken) throw new Error('no storage')
      return local.get(k) ?? null
    },
    setItem(k: string, v: string) {
      if (broken) throw new Error('no storage')
      local.set(k, v)
    },
  })
})
afterEach(() => vi.unstubAllGlobals())
const load = () => import('./backgroundPlayback.ts')

test('平时关着；开了以后重新打开应用还记得', async () => {
  const first = await load()
  expect(first.useBackgroundPlayback.getState().on).toBe(false)
  first.setBackgroundPlayback(true)
  vi.resetModules()
  expect((await load()).useBackgroundPlayback.getState().on).toBe(true)
})
test('只写在这台设备上，不放进会同步的设置里', async () => {
  const { setBackgroundPlayback } = await load()
  setBackgroundPlayback(true)
  expect([...local]).toEqual([['yuibook.backgroundPlayback', 'on']])
  const { readSettings, useSettings } = await import('./settings.ts')
  expect(useSettings.getState()).not.toHaveProperty('backgroundPlayback')
  expect(readSettings({ backgroundPlayback: true })).toEqual({})
})
test('存不下、读不到时当作关着，这一次仍然能用', async () => {
  broken = true
  const { setBackgroundPlayback, useBackgroundPlayback } = await load()
  expect(useBackgroundPlayback.getState().on).toBe(false)
  setBackgroundPlayback(true)
  expect(useBackgroundPlayback.getState().on).toBe(true)
})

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
const load = () => import('./wordColumns.ts')

test('平时两栏；选过以后重新打开应用还记得', async () => {
  const first = await load()
  expect(first.useWordColumns.getState().columns).toBe(2)
  first.setWordColumns(1)
  vi.resetModules()
  const again = await load()
  expect(again.useWordColumns.getState().columns).toBe(1)
  again.setWordColumns(2)
  vi.resetModules()
  expect((await load()).useWordColumns.getState().columns).toBe(2)
})
test('只记在这台设备上，不放进会同步的设置，也不碰收藏的栏数', async () => {
  const { setWordColumns } = await load()
  setWordColumns(1)
  expect([...local]).toEqual([['yuibook.wordColumns', '1']])
  const { readSettings, useSettings } = await import('./settings.ts')
  expect(useSettings.getState()).not.toHaveProperty('wordColumns')
  expect(readSettings({ wordColumns: 1 })).toEqual({})
})
test('存着认不得的、存不下时，当作两栏，这一次仍然能换', async () => {
  local.set('yuibook.wordColumns', '7')
  expect((await load()).useWordColumns.getState().columns).toBe(2)
  vi.resetModules()
  broken = true
  const { setWordColumns, useWordColumns } = await load()
  expect(useWordColumns.getState().columns).toBe(2)
  setWordColumns(1)
  expect(useWordColumns.getState().columns).toBe(1)
})

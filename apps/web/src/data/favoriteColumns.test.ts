import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const local = new Map<string, string>()
let broken = false
beforeEach(() => {
  local.clear()
  broken = false
  vi.resetModules()
  vi.stubGlobal('innerWidth', 1440)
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
const load = () => import('./favoriteColumns.ts')
/** 重新打开应用，看手机和宽屏各排几栏 */
async function shown() {
  vi.resetModules()
  const { chosenColumns, useFavoriteColumns } = await load()
  const { choice } = useFavoriteColumns.getState()
  return [chosenColumns(choice, 'phone'), chosenColumns(choice, 'wide')]
}

test('第一次打开，手机一栏，iPad 和电脑两栏，而且不算自己选过', async () => {
  expect(await shown()).toEqual([1, 2])
  expect([...local]).toEqual([])
})
test('手机和宽屏各记各的，重新打开还在', async () => {
  const { setFavoriteColumns } = await load()
  setFavoriteColumns('wide', 3)
  expect(await shown()).toEqual([1, 3])
  const again = await load()
  again.setFavoriteColumns('phone', 2)
  again.setFavoriteColumns('wide', 1)
  expect(await shown()).toEqual([2, 1])
})
test('只记在这台设备上，不在会同步的设置里', async () => {
  const { setFavoriteColumns } = await load()
  setFavoriteColumns('wide', 3)
  expect([...local]).toEqual([['yuibook.favoriteColumns', '{"wide":3}']])
  const { readSettings, useSettings } = await import('./settings.ts')
  expect(useSettings.getState()).not.toHaveProperty('favoriteColumns')
  expect(readSettings({ favoriteColumns: 3 })).toEqual({})
})
test('早一版自己选过的接着用，没有选过的不当成选了', async () => {
  const old = (favoriteColumns: unknown) => local.set('yuibook.settings', JSON.stringify({ state: { favoriteColumns }, version: 0 }))
  old(3)
  expect(await shown()).toEqual([1, 3])
  old(null)
  expect(await shown()).toEqual([1, 2])
  vi.stubGlobal('innerWidth', 390)
  old(2)
  expect(await shown()).toEqual([2, 2])
  // 手机上从来不能排三栏
  old(3)
  expect(await shown()).toEqual([1, 2])
})
test('存着认不得的、存不下时，用平时的栏数，这一次仍然能换', async () => {
  for (const bad of ['7', '{"phone":3,"wide":0}', '{', 'null']) {
    local.set('yuibook.favoriteColumns', bad)
    expect(await shown()).toEqual([1, 2])
  }
  vi.resetModules()
  broken = true
  const { chosenColumns, setFavoriteColumns, useFavoriteColumns } = await load()
  setFavoriteColumns('phone', 2)
  expect(chosenColumns(useFavoriteColumns.getState().choice, 'phone')).toBe(2)
})

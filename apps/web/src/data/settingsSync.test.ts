import { recordSchemas } from '@yuibook/shared'
import { beforeEach, expect, test } from 'vitest'
import { put } from './commands/core.ts'
import { dataStore, getData, setSettings, useSettings } from './index.ts'
import { followSettings } from './settingsSync.ts'

const recordOf = (place: string) => getData().records.settings.get(place)?.values
const arrive = (id: string, values: Record<string, unknown>) => dataStore.write([put('settings', recordSchemas.settings.parse({ id, updatedAt: Date.now() + 1000, values }))])
let started = false
beforeEach(() => {
  if (started) return
  started = true
  // 以前存在 localStorage 里的
  useSettings.setState({ theme: 'dark', zoom: 2, nativeLang: 'ja' })
  followSettings('ipad')
})

test('以前换过的记下来，没有换过的不记；字号记在这一种设备里', () => {
  expect(recordOf('all')).toEqual({ theme: 'dark' })
  expect(recordOf('ipad')).toEqual({ zoom: 2 })
  expect(recordOf('phone')).toBeUndefined()
})
test('改了就记，和以前一样的不重写', () => {
  setSettings({ voice: 'Kore', panelRatio: 0.4 })
  expect(recordOf('all')).toEqual({ theme: 'dark', voice: 'Kore' })
  expect(recordOf('ipad')).toEqual({ zoom: 2, panelRatio: 0.4 })
  const before = getData().records.settings
  setSettings({ voice: 'Kore' })
  expect(getData().records.settings).toBe(before)
})
test('别的设备改的换到画面上，不会又写回去；看不懂的不用，也不弄丢', () => {
  arrive('all', { theme: 'light', voice: 'Kore', tap: 'unknown', later: [1] })
  expect(useSettings.getState()).toMatchObject({ theme: 'light', voice: 'Kore', tap: 'once' })
  setSettings({ rate: 1.5 })
  expect(recordOf('all')).toEqual({ theme: 'light', voice: 'Kore', tap: 'unknown', later: [1], rate: 1.5 })
})
test('推断的母语不自动写入访客记录，手选和同步都独立于界面语言', () => {
  expect(useSettings.getState().nativeLang).toBe('ja')
  expect(recordOf('all')).not.toHaveProperty('nativeLang')
  setSettings({ nativeLang: 'en', uiLanguage: 'zh-Hans' })
  expect(recordOf('all')).toMatchObject({ nativeLang: 'en', uiLanguage: 'zh-Hans' })
  arrive('all', { nativeLang: 'ko' })
  expect(useSettings.getState().nativeLang).toBe('en')
  arrive('all', { nativeLang: 'zh-Hans' })
  expect(useSettings.getState().nativeLang).toBe('zh-Hans')
})
test('手机上的字号不影响 iPad；摊开哪一本不在眼前换', () => {
  arrive('phone', { zoom: -1 })
  arrive('all', { openBookId: 'oz' })
  expect(useSettings.getState()).toMatchObject({ zoom: 2, openBookId: null })
})
test('在别的设备上打开 AI 自动修正分词，这边的资料库也马上跟着换；没有换过的不记', () => {
  expect(recordOf('all')).not.toHaveProperty('recut')
  expect(getData().library.recut).toBe(false)
  arrive('all', { recut: true })
  expect([useSettings.getState().recut, getData().library.recut]).toEqual([true, true])
  setSettings({ recut: false })
  expect(recordOf('all')).toMatchObject({ recut: false })
  expect(getData().library.recut).toBe(false)
})
test('旧设置默认点搜索结果直接解释，切换到仅定位会同步，朗读方式独立', () => {
  expect(useSettings.getState().searchResult).toBe('explain')
  setSettings({ searchResult: 'locate' })
  expect(recordOf('all')).toMatchObject({ searchResult: 'locate' })
  arrive('all', { searchResult: 'unknown', tap: 'quiet' })
  expect(useSettings.getState()).toMatchObject({ searchResult: 'locate', tap: 'quiet' })
  arrive('all', { searchResult: 'explain' })
  expect(useSettings.getState()).toMatchObject({ searchResult: 'explain', tap: 'quiet' })
})

test('句子操作、播放条按设备类型保存，旧设置仍保留原来的朗读选择', () => {
  expect(useSettings.getState()).toMatchObject({ sentenceAction: 'actions', playerBar: 'auto' })
  const saved = { sentenceAction: 'listen', playerBar: 'hidden' } as const
  setSettings(saved)
  expect(recordOf('ipad')).toMatchObject(saved)
  expect(recordOf('all')).not.toHaveProperty('sentenceAction')
  expect(recordOf('all')).not.toHaveProperty('playerBar')
  arrive('phone', { sentenceAction: 'none', playerBar: 'always' })
  expect(useSettings.getState()).toMatchObject(saved)
  arrive('ipad', { sentenceAction: 'unknown', playerBar: 1 })
  expect(useSettings.getState()).toMatchObject(saved)
})

test('手动主题色在所有设备间同步且独立于深浅模式，无效值被忽略，切回 null 恢复跟随当前书', () => {
  expect(useSettings.getState().themeColor).toBeNull()
  setSettings({ themeColor: '#1D6F4E' })
  expect(recordOf('all')).toMatchObject({ themeColor: '#1d6f4e' })
  expect(recordOf('ipad')).not.toHaveProperty('themeColor')

  arrive('all', { themeColor: '#2A6F4E', theme: 'dark' })
  expect(useSettings.getState()).toMatchObject({ themeColor: '#2a6f4e', theme: 'dark' })

  arrive('all', { themeColor: 'not-a-color', theme: 'light' })
  expect(useSettings.getState()).toMatchObject({ themeColor: '#2a6f4e', theme: 'light' })

  arrive('all', { themeColor: null })
  expect(useSettings.getState()).toMatchObject({ themeColor: null, theme: 'light' })
})

test('别的设备还是早一版，送来收藏的密度和栏数，不影响这里；云端的也不去掉', () => {
  arrive('ipad', { compactFavorites: true, favoriteColumns: 3 })
  expect(useSettings.getState()).not.toHaveProperty('favoriteColumns')
  setSettings({ playerBar: 'always' })
  expect(recordOf('ipad')).toMatchObject({ compactFavorites: true, favoriteColumns: 3, playerBar: 'always' })
})

test('收藏的先后每台设备都一样；看不懂的值不用', () => {
  expect(useSettings.getState().favoriteOrder).toBe('recent')
  setSettings({ favoriteOrder: 'book' })
  expect(recordOf('all')).toMatchObject({ favoriteOrder: 'book' })
  expect(recordOf('ipad') ?? {}).not.toHaveProperty('favoriteOrder')
  arrive('all', { favoriteOrder: 'unknown' })
  expect(useSettings.getState().favoriteOrder).toBe('book')
  arrive('all', { favoriteOrder: 'oldest' })
  expect(useSettings.getState().favoriteOrder).toBe('oldest')
})

test('详解仅跟随当前设备类别，不上传本机纸色开关', () => {
  setSettings({ analysisMode: 'peek' })
  expect(recordOf('ipad')).toMatchObject({ analysisMode: 'peek' })
  expect(recordOf('all')).not.toHaveProperty('analysisMode')
  arrive('phone', { analysisMode: 'inline' })
  expect(useSettings.getState().analysisMode).toBe('peek')
  arrive('ipad', { analysisMode: 'card' })
  expect(useSettings.getState().analysisMode).toBe('card')
  expect(recordOf('ipad')).not.toHaveProperty('readerLayers')
})

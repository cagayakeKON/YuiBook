import { beforeEach, expect, test } from 'vitest'
import { mergePersistedSettings, normalizeThemeColor, placeOf, readSettings, screenOf, setSettings, themeFor, useSettings } from './settings.ts'

test('朗读范围默认只读一句，跨设备共用，切换时保留点按方式', () => {
  expect(useSettings.getState().tap).toBe('once')
  for (const screen of ['computer', 'ipad', 'phone'] as const) expect(placeOf('tap', screen)).toBe('all')
  setSettings({ sentenceAction: 'explain' })
  setSettings({ tap: 'onward' })
  expect(useSettings.getState()).toMatchObject({ tap: 'onward', sentenceAction: 'explain' })
})

test('自动补充例句默认开启，旧设置沿用默认值，关闭后各屏幕共用', () => {
  const initial = useSettings.getInitialState()
  expect(initial.autoWordStudy).toBe(true)
  expect(mergePersistedSettings({}, initial).autoWordStudy).toBe(true)
  expect(mergePersistedSettings({ autoWordStudy: false }, initial).autoWordStudy).toBe(false)
  expect(readSettings({ autoWordStudy: false })).toEqual({ autoWordStudy: false })
  expect(readSettings({ autoWordStudy: 'false' })).toEqual({})
  for (const screen of ['computer', 'phone', 'ipad'] as const) expect(placeOf('autoWordStudy', screen)).toBe('all')
})

test('AI 修正分词默认关闭，旧设置和损坏值也是关闭，打开后各屏幕共用', () => {
  const initial = useSettings.getInitialState()
  expect(initial.recut).toBe(false)
  for (const saved of [{}, { recut: 'true' }, { recut: null }]) expect(mergePersistedSettings(saved, initial).recut).toBe(false)
  expect(mergePersistedSettings({ recut: true }, initial).recut).toBe(true)
  expect(readSettings({ recut: true })).toEqual({ recut: true })
  expect(readSettings({ recut: 'true' })).toEqual({})
  for (const screen of ['computer', 'phone', 'ipad'] as const) expect(placeOf('recut', screen)).toBe('all')
})

test('Android 和 iPhone 共用手机背景偏好，与 iPad、电脑分开，主题色仍通用', () => {
  for (const device of ['android', 'iphone', 'ipad', 'windows'] as const) {
    const screen = screenOf(device)
    expect(placeOf('phoneBackground', screen)).toBe(device === 'ipad' ? 'ipad' : device === 'windows' ? 'computer' : 'phone')
    expect(placeOf('themeColor', screen)).toBe('all')
  }
})

test('手机背景独立于主题色，旧版本和损坏偏好回到渐变', () => {
  const initial = useSettings.getInitialState()
  for (const phoneBackground of ['gradient', 'flat', 'tint'] as const) {
    expect(readSettings({ phoneBackground })).toEqual({ phoneBackground })
    expect(mergePersistedSettings({ phoneBackground, themeColor: '#589bee' }, initial)).toMatchObject({ phoneBackground, themeColor: '#589bee' })
  }
  expect(readSettings({ phoneBackground: 'bad' })).toEqual({})
  for (const saved of [{}, { phoneBackground: 'bad' }]) expect(mergePersistedSettings(saved, initial).phoneBackground).toBe('gradient')
})

beforeEach(() => {
  useSettings.setState(useSettings.getInitialState())
})

test('切到和系统一样的深浅，就回到跟着系统走', () => {
  expect(themeFor(true, false)).toBe('dark')
  expect(themeFor(false, false)).toBe('system')
  expect(themeFor(false, true)).toBe('light')
  expect(themeFor(true, true)).toBe('system')
})

test('主题色默认跟随当前书，有效十六进制颜色规范化保存，无效值回退为跟随当前书', () => {
  expect(useSettings.getState().themeColor).toBeNull()
  expect(normalizeThemeColor('#1D6F4E')).toBe('#1d6f4e')
  expect(normalizeThemeColor(' #ABCDEF ')).toBe('#abcdef')
  for (const bad of [null, undefined, '', '#123', 'red', '#gggggg', 42, {}]) expect(normalizeThemeColor(bad)).toBeNull()

  setSettings({ themeColor: ' #1D6F4E ' })
  expect(useSettings.getState().themeColor).toBe('#1d6f4e')
  setSettings({ themeColor: 'invalid-color' })
  expect(useSettings.getState().themeColor).toBeNull()
})

test('readSettings 接受有效主题色与 null，忽略损坏或非法主题色', () => {
  expect(readSettings({ themeColor: ' #1F5CB0 ', theme: 'dark' })).toEqual({ themeColor: '#1f5cb0', theme: 'dark' })
  expect(readSettings({ themeColor: null })).toEqual({ themeColor: null })
  expect(readSettings({ themeColor: 'not-hex', theme: 'light' })).toEqual({ theme: 'light' })
  expect(readSettings({ themeColor: '#fff' })).toEqual({})
  expect(readSettings({ themeColor: 123 })).toEqual({})
})

test('旧版或损坏的本地持久化设置在恢复时安全回退为跟随当前书', () => {
  const base = useSettings.getInitialState()
  expect(mergePersistedSettings(null, base)).toMatchObject({ themeColor: null })
  expect(mergePersistedSettings({ theme: 'dark', zoom: 2 }, base)).toMatchObject({ theme: 'dark', zoom: 2, themeColor: null })
  expect(mergePersistedSettings({ theme: 'light', themeColor: 'oops' }, base)).toMatchObject({ theme: 'light', themeColor: null })
  expect(mergePersistedSettings({ theme: 'dark', themeColor: '#8C3F7A' }, base)).toMatchObject({ theme: 'dark', themeColor: '#8c3f7a' })
})

test('打开方式独立于点句动作，兼容缺项、无效值和已保存的分栏高度', () => {
  const first = useSettings.getInitialState()
  for (const analysisMode of [undefined, null, 'bad']) {
    expect(mergePersistedSettings({ analysisMode, sentenceAction: 'both', splitRatio: 0.41 }, first)).toMatchObject({ analysisMode: 'split', sentenceAction: 'both', splitRatio: 0.41 })
  }
  for (const mode of ['peek', 'card', 'inline', 'split']) expect(readSettings({ analysisMode: mode })).toEqual({ analysisMode: mode })
  expect(readSettings({ analysisMode: 'other' })).toEqual({})
  for (const screen of ['phone', 'ipad', 'computer'] as const) expect(placeOf('analysisMode', screen)).toBe(screen)
})

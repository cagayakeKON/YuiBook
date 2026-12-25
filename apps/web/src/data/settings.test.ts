import { beforeEach, expect, test } from 'vitest'
import { mergePersistedSettings, normalizeThemeColor, readSettings, setSettings, themeFor, useSettings } from './settings.ts'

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

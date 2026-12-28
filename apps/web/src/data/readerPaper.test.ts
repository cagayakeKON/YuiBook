import { describe, expect, it } from 'vitest'
import { layerPreference, paperPreference } from './readerPaper.ts'

describe('阅读纸色', () => {
  it.each(['light', 'dark'] as const)('应用 %s 时共用手选纸色，实际明暗变化后重置', (app) => {
    const other = app === 'dark' ? 'light' : 'dark'
    let value: string | null = null
    const open = () =>
      paperPreference(() => ({
        getItem: () => value,
        setItem: (_, v) => {
          value = v
        },
        removeItem: () => {
          value = null
        },
      }))
    const tab = open()
    expect(tab.current(app)).toBe(app)
    for (const mode of [other, 'theme', 'white'] as const) {
      tab.choose(mode, app)
      expect(tab.current(app)).toBe(mode)
      expect(open().current(app)).toBe(mode)
      open().current(other)
      expect(value).toBeNull()
      expect(tab.current(app)).toBe(app)
    }
    value = 'garbage'
    expect(tab.current(app)).toBe(app)
  })
  it('禁用本机存储时保留本次会话，应用变暗后清除', () => {
    const tab = paperPreference(() => {
      throw new Error('disabled')
    })
    tab.choose('dark', 'light')
    expect(tab.current('light')).toBe('dark')
    tab.current('dark')
    expect(tab.current('light')).toBe('light')
  })
})

it('四种跟色组合逐一重开，本机存储不可用时保留本次选择', () => {
  let saved: string | null = null
  const open = () =>
    layerPreference(() => ({
      getItem: () => saved,
      setItem: (_, value) => {
        saved = value
      },
    }))
  expect(open().current()).toEqual({ analysis: false, dialogs: false })
  const memory = layerPreference(() => {
    throw Error('offline')
  })
  for (const analysis of [true, false])
    for (const dialogs of [true, false]) {
      const value = { analysis, dialogs }
      open().choose(value)
      expect(open().current()).toEqual(value)
      memory.choose(value)
      expect(memory.current()).toEqual(value)
    }
})

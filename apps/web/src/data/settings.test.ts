import { expect, test } from 'vitest'
import { themeFor } from './settings.ts'

test('切到和系统一样的深浅，就回到跟着系统走', () => {
  expect(themeFor(true, false)).toBe('dark')
  expect(themeFor(false, false)).toBe('system')
  expect(themeFor(false, true)).toBe('light')
  expect(themeFor(true, true)).toBe('system')
})

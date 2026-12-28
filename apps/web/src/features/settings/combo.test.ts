import { expect, test } from 'vitest'
import { comboOf } from './WindowsSettings.tsx'

const keys = (code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => comboOf({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held })
test('按下的组合写成系统认识的样子，按键按位置认，不受输入法和大小写影响', () => {
  expect(keys('KeyK', { ctrlKey: true, altKey: true })).toBe('Ctrl+Alt+K')
  expect(keys('Digit1', { altKey: true, shiftKey: true })).toBe('Alt+Shift+1')
  expect(keys('F12', { ctrlKey: true })).toBe('Ctrl+F12')
})
test('会挡住平时打字和系统自己的组合不收', () => {
  expect(keys('KeyK')).toBeNull()
  expect(keys('KeyK', { shiftKey: true })).toBeNull()
  expect(keys('KeyK', { ctrlKey: true, metaKey: true })).toBeNull()
  for (const code of ['ControlLeft', 'Space', 'Enter', 'F13', 'ArrowUp']) expect(keys(code, { ctrlKey: true })).toBeNull()
})

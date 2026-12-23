import { expect, test } from 'vitest'
import { matchUiLanguage, pseudo, resources, uiLanguages } from './index.ts'

test.each([
  [['zh-CN'], 'zh-Hans'],
  [['zh-TW', 'en'], 'zh-Hans'],
  [['en-GB'], 'en'],
  [['ja', 'zh-CN'], 'zh-Hans'],
  // 都不会就用英语
  [['ja', 'fr'], 'en'],
  [[], 'en'],
] as const)('系统的语言是 %j 时，界面用 %s', (wanted, code) => {
  expect(matchUiLanguage(wanted)).toBe(code)
})
test('每种界面语言都有名字，能选到', () => {
  expect(uiLanguages.map((l) => l.code).sort()).toEqual(Object.keys(resources).sort())
})
test('假语言变长、带括号，要填的地方不动', () => {
  const text = pseudo({ a: { b: 'Saved {{count}} words' } }).a.b
  expect(text.length).toBeGreaterThan('Saved {{count}} words'.length * 1.2)
  expect(text).toMatch(/^\[.*\]$/)
  expect(text).toContain('{{count}}')
})

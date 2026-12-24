import { expect, test } from 'vitest'
import { requestFor } from './request.ts'

test('句子和词条开着时同步了另一种语言，加载、撤销、切回都不能再次问 AI', () => {
  const start = requestFor(null, 1, 'zh-Hans')
  expect(start.allowed).toBe(true)
  const changed = requestFor(start, 1, 'en')
  expect(changed.allowed).toBe(false)
  expect(requestFor(changed, 1, 'en')).toBe(changed)
  const back = requestFor(changed, 1, 'zh-Hans')
  expect(back.allowed).toBe(false)
  expect(requestFor(back, 2, 'zh-Hans').allowed).toBe(true)
})

test('同一个选区读取失败后只重试读取，重新选字才可以再次问 AI', () => {
  const selection = { id: 's1' }
  const saved = requestFor(null, selection, 'ja')
  const failed = requestFor(saved, selection, 'ja', true)
  expect(failed.allowed).toBe(false)
  expect(requestFor(failed, selection, 'ja').allowed).toBe(false)
  expect(requestFor(failed, { ...selection }, 'ja').allowed).toBe(true)
})

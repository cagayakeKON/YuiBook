import { expect, it } from 'vitest'
import { troubleOf } from './trouble.ts'

it('缓存读取失败和服务返回的数据残缺分别说明', () => {
  expect(troubleOf('storage.cache')).toBe('read')
  expect(troubleOf('ai.response')).toBe('bad')
})

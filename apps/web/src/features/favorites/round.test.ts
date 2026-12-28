import { expect, test } from 'vitest'
import { progress, roundSchema, startRound } from './round.ts'

test('复习队列恢复跳过删除与取消标记，下一轮只保留未掌握项', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const s = roundSchema.parse({
    ...startRound(ids),
    answers: [
      { at: 0, choice: 'known' },
      { at: 1, choice: 'skip' },
    ],
    meaning: true,
  })
  const p = progress(s, new Set(['b', 'e', 'new']))
  expect(p).toMatchObject({ index: 4, left: ['b', 'e'], known: 1 })
  expect(s.queue).toEqual(ids)
  const next = startRound(p.left, s)
  expect(next).toMatchObject({ round: 2, meaning: false, answers: [] })
  expect(next.queue.sort()).toEqual(['b', 'e'])
  expect(roundSchema.safeParse({ ...s, queue: ['a', 'a'] }).success).toBe(false)
})

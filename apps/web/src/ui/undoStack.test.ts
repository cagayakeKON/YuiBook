import { expect, test } from 'vitest'
import { createUndoStack, type Step } from './undoStack.ts'

const setup = () => {
  const undone: string[] = []
  const stack = createUndoStack()
  const step = (text: string): Step => ({ text, undo: () => undone.push(text) })
  return { undone, stack, step }
}
test('连着做两件事，从后往前一步步退回去', () => {
  const { undone, stack, step } = setup()
  stack.push(step('移除 A'))
  stack.push(step('移除 B'))
  stack.undo()
  stack.undo()
  expect(undone).toEqual(['移除 B', '移除 A'])
  expect(stack.undo()).toBeNull()
})
test('前一条提示没看完就被顶掉，退完后一步再给看前一步', () => {
  const { stack, step } = setup()
  const [a, b] = [step('移除 A'), step('移除 B')]
  stack.push(a)
  stack.cover(a)
  stack.push(b)
  expect(stack.undo()?.next?.text).toBe('移除 A')
})
test('前一条早就自己消失了，不再跳出来', () => {
  const { stack, step } = setup()
  stack.push(step('移除 A'))
  stack.push(step('移除 B'))
  expect(stack.undo()?.next).toBeUndefined()
})
test('只记最近的 30 步', () => {
  const { stack, step } = setup()
  for (let i = 0; i < 40; i++) stack.push(step(String(i)))
  let count = 0
  while (stack.undo()) count++
  expect(count).toBe(30)
})

test('撤销不会清理付费内容，只有离开撤销历史才清理', () => {
  const stack = createUndoStack()
  let count = 0
  const remove = {
    text: '移除',
    undo: () => {},
    discard: () => {
      count++
    },
  }
  stack.push(remove)
  stack.undo()
  expect(count).toBe(0)
  stack.push(remove)
  for (let i = 0; i < 30; i++) stack.push({ text: 'a', undo: () => {} })
  expect(count).toBe(1)
})

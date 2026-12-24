import { beforeEach, expect, it, vi } from 'vitest'
import { diagnostics } from '../diagnostics.ts'
import { undoToast, withUndo } from './Toast.tsx'

beforeEach(() => diagnostics.open(''))
const failure = { area: 'explain', code: 'explain.redo', level: 'error', message: '重新解释失败' } as const
it('重新生成失败不创建撤销动作，交给提醒队列', async () => {
  await withUndo(
    async () => {
      throw new Error('private')
    },
    '完成',
    '撤销',
    failure,
  )
  expect(undoToast()).toBe(false)
  expect(diagnostics.notices.getState()).toMatchObject([failure])
})
it('撤销回调拒绝时显示失败并屏蔽具体异常', async () => {
  await withUndo(
    async () => async () => {
      throw new Error('private')
    },
    '完成',
    '撤销',
    failure,
  )
  expect(undoToast()).toBe(true)
  await vi.waitFor(() => expect(diagnostics.notices.getState()[0]?.code).toBe('storage.undo'))
  expect(diagnostics.export()).not.toContain('private')
})

import { expect, test, vi } from 'vitest'
import { toast, undoToast } from './Toast.tsx'

test('Ctrl+Z 穿过临时提示，不能触发跳转、播放或打开任务', () => {
  const go = vi.fn()
  const undo = vi.fn()
  toast('edit', { label: 'undo', run: undo })
  toast('done', { label: 'go', run: go, passing: true })
  expect(undoToast()).toBe(true)
  expect(go).not.toHaveBeenCalled()
  expect(undo).toHaveBeenCalledOnce()
})

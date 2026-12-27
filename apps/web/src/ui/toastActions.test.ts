import { expect, test, vi } from 'vitest'
import { closeToast, toast, toastOpen, undoToast, withdrawAside } from './Toast.tsx'

test('Ctrl+Z 穿过临时提示，不能触发跳转、播放或打开任务', () => {
  const go = vi.fn()
  const undo = vi.fn()
  toast('edit', { label: 'undo', run: undo })
  toast('done', { label: 'go', run: go, passing: true })
  expect(undoToast()).toBe(true)
  expect(go).not.toHaveBeenCalled()
  expect(undo).toHaveBeenCalledOnce()
})

test('打开弹窗时，只有顺便一提的让开，撤销留着', () => {
  toast('install', { label: 'how', run: vi.fn(), aside: true })
  withdrawAside()
  expect(toastOpen()).toBe(false)
  const undo = vi.fn()
  toast('removed', { label: 'undo', run: undo })
  withdrawAside()
  expect(toastOpen()).toBe(true)
  expect(undoToast()).toBe(true)
  expect(undo).toHaveBeenCalledOnce()
  closeToast()
})

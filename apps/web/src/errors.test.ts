import { beforeEach, expect, test, vi } from 'vitest'
import { diagnostics, report } from './diagnostics.ts'
import { attempt, background, fallback, handleFailure } from './errors.ts'

const logs = () => JSON.parse(diagnostics.export()).events
const notice = { area: 'settings', code: 'account.failed', level: 'error' } as const
beforeEach(() => diagnostics.open('unit'))

test('同步异常和异步拒绝都在入口接住，成功时保留返回值且不多执行', async () => {
  const call = vi.fn(() => false)
  expect(await attempt(call, notice)).toEqual({ ok: true, value: false })
  expect(call).toHaveBeenCalledOnce()
  expect(logs()).toEqual([])
  const error = Error('secret')
  expect(
    await attempt(() => {
      throw error
    }, notice),
  ).toEqual({ ok: false, error })
  await background(Promise.reject(Error('private')), notice)
  expect(logs()).toHaveLength(2)
  expect(diagnostics.notices.getState()).toHaveLength(1)
  expect(diagnostics.export()).not.toMatch(/secret|private/)
})
test('原位说明与可选降级只记日志，同一错误到达界面仍能提示一次', async () => {
  const error = Error('private')
  report({ area: 'network', code: 'timeout', level: 'error', visible: true }, error)
  await background(Promise.reject(error), { ...notice, message: 'retry here' })
  expect(diagnostics.notices.getState()).toMatchObject([{ message: 'retry here' }])
  expect(logs()).toMatchObject([{ code: 'timeout' }])
  expect(diagnostics.export()).not.toContain('retry here')
  diagnostics.dismiss()
  await background(
    () => {
      throw Error('bad')
    },
    { ...notice, visible: true },
  )
  expect(await fallback(Promise.reject(Error('bad')), 23, { area: 'reader', code: 'storage.read', level: 'warning' })).toBe(23)
  expect(await fallback(Promise.resolve(0), 23, notice)).toBe(0)
  expect(diagnostics.notices.getState()).toEqual([])
  expect(logs()).toHaveLength(3)
})
test('同一失败跨层升级只留严重提示，保留重试动作，不影响另一个操作', () => {
  const err = Error('not for export')
  const retry = vi.fn(async () => {})
  handleFailure(err, notice)
  handleFailure(err, { area: 'storage', level: 'critical', code: 'storage.write', retry })
  handleFailure(err, notice)
  expect(diagnostics.notices.getState()).toMatchObject([{ level: 'critical', retry }])
  expect(logs()).toMatchObject([{ level: 'critical', code: 'storage.write' }])
  diagnostics.open('next')
  handleFailure(err, notice)
  expect(logs()).toHaveLength(1)
  expect(diagnostics.notices.getState()).toMatchObject([notice])
})
test('安全回退的结果不能掩盖已知的严重错误', async () => {
  const value = await fallback(Promise.reject(Error('quota')), null, { area: 'storage', level: 'critical', code: 'storage.paid' })
  expect(value).toBeNull()
  expect(diagnostics.notices.getState()).toMatchObject([{ level: 'critical' }])
})

test('同一失败延迟到达外层时不再重复弹条，严重错误允许重新打开补存入口', () => {
  const cause = new Error('storage.paid')
  const paid = { area: 'storage', level: 'critical', code: 'storage.paid' } as const
  handleFailure(cause, paid)
  diagnostics.dismiss()
  handleFailure(cause, notice)
  expect(diagnostics.notices.getState()).toEqual([])
  handleFailure(cause, paid)
  expect(diagnostics.notices.getState()).toMatchObject([paid])
  expect(logs()).toHaveLength(1)
})
test('撤销提示排队时同一失败的普通通知消费后不再追加', () => {
  const cause = Error('private')
  handleFailure(cause, notice)
  diagnostics.dismiss()
  handleFailure(cause, { ...notice, code: 'storage.undo' })
  expect(diagnostics.notices.getState()).toEqual([])
})

test('用户主动重试后同一个异常仍保留下一次重试按钮', async () => {
  const cause = Error('private')
  const retry = async () => {
    throw cause
  }
  const request = { ...notice, retry }
  await attempt(retry, request)
  const first = diagnostics.notices.getState()[0]
  if (!first) throw Error('expected notice')
  diagnostics.dismiss(first)
  await attempt(retry, first)
  expect(diagnostics.notices.getState()).toMatchObject([{ retry }])
})

test('自动恢复标签不允许吞掉严重弹窗', async () => {
  await fallback(Promise.reject(Error('quota')), null, { area: 'storage', code: 'storage.paid', level: 'critical', recovering: true })
  expect(diagnostics.notices.getState()).toMatchObject([{ level: 'critical' }])
})

import type { TFunction } from 'i18next'
import { beforeEach, expect, it, vi } from 'vitest'
import { ServerTrouble } from '../../data/sync/server.ts'
import { diagnostics } from '../../diagnostics.ts'
import { accountRequest } from './words.ts'

const t = ((key: string) => key) as TFunction<'account'>
beforeEach(() => diagnostics.open(''))
it('登录与授权表单已有说明时统一记录并保留字段反馈', async () => {
  const inline = vi.fn()
  const result = await accountRequest(
    () => {
      throw new ServerTrouble('taken')
    },
    t,
    inline,
  )
  expect(result.ok).toBe(false)
  expect(inline).toHaveBeenCalledWith('problem.taken')
  expect(diagnostics.notices.getState()).toEqual([])
  expect(diagnostics.export()).toContain('account.failed')
})
it('操作没有表单反馈时向提示队列提交翻译后的原因', async () => {
  const cause = new ServerTrouble('timeout')
  diagnostics.report({ level: 'error', area: 'network', code: 'timeout', visible: true }, cause)
  await accountRequest(async () => {
    throw cause
  }, t)
  expect(diagnostics.notices.getState()).toMatchObject([{ message: 'problem.timeout' }])
  expect(JSON.parse(diagnostics.export()).events).toHaveLength(1)
})

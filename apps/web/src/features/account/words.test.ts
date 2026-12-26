import type { TFunction } from 'i18next'
import { beforeEach, expect, it, vi } from 'vitest'
import { ServerTrouble } from '../../data/sync/server.ts'
import { diagnostics } from '../../diagnostics.ts'
import { accountRequest, whyNot } from './words.ts'

const t = ((key: string) => key) as TFunction<'account'>
vi.stubGlobal('location', { origin: 'https://books.example.com' })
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
it('说明里写明是哪一台服务器：平时是当前网站，另有指明的用指明的', () => {
  const said = vi.fn((key: string) => key)
  whyNot('cookies', said as unknown as TFunction<'account'>)
  expect(said).toHaveBeenLastCalledWith('problem.cookies', expect.objectContaining({ host: 'books.example.com' }))
  whyNot('foreign', said as unknown as TFunction<'account'>, { from: 'sync.example.com' })
  expect(said).toHaveBeenLastCalledWith('problem.foreign', expect.objectContaining({ from: 'sync.example.com' }))
})

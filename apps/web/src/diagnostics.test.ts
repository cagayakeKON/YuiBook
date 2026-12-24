import { expect, test, vi } from 'vitest'
import { createDiagnostics } from './diagnostics.ts'

function make() {
  const data = new Map<string, string>()
  const clock = { now: 0 }
  const d = createDiagnostics(() => clock.now)
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) }
  d.open('one', storage)
  return { clock, data, d, storage }
}
test('本机日志只包含白名单字段，按账号隔离，重新打开仍能下载', () => {
  const { d, storage, data } = make()
  const sensitive = { code: 'password=private', area: 'jobs' as const, level: 'error' as const, message: 'private', stack: 'private', token: 'private' }
  d.report(sensitive)
  d.report({ area: 'jobs', code: 'task.pause', level: 'info' })
  expect(d.summary()).toMatchObject({ count: 2, first: 0, last: 0, lastError: { code: 'unknown' } })
  expect(JSON.stringify(d.summary())).not.toContain('private')
  expect(d.export()).not.toContain('private')
  expect(data.get('one')).not.toContain('private')
  d.open('two', storage)
  expect(d.summary()).toMatchObject({ count: 0, lastError: undefined })
  expect(d.export()).not.toContain('task.pause')
  d.open('one', storage)
  expect(d.export()).toContain('task.pause')
})
test('只保留最近一千条和七天以内的条目，拒绝损坏或夹带原文的记录', () => {
  const { d, clock, data, storage } = make()
  data.set('one', JSON.stringify([{ time: 0, code: 'task.pause', area: 'jobs', level: 'info', more: 'secret' }]))
  d.open('one', storage)
  expect(d.export()).not.toContain('secret')
  for (let i = 0; i < 1005; i++) {
    clock.now++
    d.report({ area: 'jobs', code: 'task.pause', level: 'info' })
  }
  expect(JSON.parse(d.export()).events).toHaveLength(1000)
  expect(d.summary().count).toBe(1000)
  clock.now += 7 * 86400000
  expect(d.summary().count).toBe(0)
  expect(JSON.parse(d.export()).events).toHaveLength(0)
  data.set('two', '{')
  d.open('two', storage)
  expect(JSON.parse(d.export()).events).toHaveLength(0)
})
test('存储不能用时内存仍可导出，不递归提示', () => {
  const { d } = make()
  d.open('one', {
    getItem: () => null,
    setItem() {
      throw Error('storage')
    },
  })
  d.report({ code: 'storage.pause', area: 'jobs', level: 'critical' })
  expect(d.summary()).toMatchObject({ count: 1, temporary: true })
  expect(d.export()).toContain('storage.pause')
  expect(d.notices.getState()).toHaveLength(1)
})
test('已有提示和自动重试不重复通知，普通错误一次，严重错误优先且重试不重新计费', async () => {
  const { d } = make()
  const e = { code: 'task.failed', area: 'jobs' as const, level: 'error' as const }
  d.report({ ...e, visible: true })
  d.report({ ...e, recovering: true })
  expect(d.notices.getState()).toHaveLength(0)
  d.report(e)
  d.report(e)
  const retry = vi.fn(async () => {})
  d.report({ ...e, code: 'storage.pause', level: 'critical', retry })
  expect(d.notices.getState().map((n) => n.code)).toEqual(['storage.pause', 'task.failed'])
  await d.notices.getState()[0]?.retry?.()
  expect(retry).toHaveBeenCalledOnce()
  d.dismiss()
  expect(d.notices.getState()).toHaveLength(1)
})

test('同账号的两个页面轮流记日志，下载和继续写入均保留另一页的操作', () => {
  const { d, storage, clock } = make()
  const other = createDiagnostics(() => clock.now)
  other.open('one', storage)
  d.report({ area: 'app', code: 'app.ready', level: 'info' })
  other.report({ area: 'app', code: 'app.error', level: 'critical' })
  expect(other.export()).toContain('app.ready')
  expect(d.export()).toContain('app.error')
  d.report({ area: 'app', code: 'app.download', level: 'info' })
  expect(JSON.parse(other.export()).events).toHaveLength(3)
})
test('严重错误按顺序重试，重复通知不挤掉原回调，普通提醒排在后面', () => {
  const { d } = make()
  d.report({ area: 'jobs', level: 'warning', code: 'task.failed' })
  const first = { area: 'storage', level: 'critical', code: 'storage.write', retry: vi.fn() } as const
  d.report(first)
  d.report({ ...first, retry: vi.fn() })
  d.report({ area: 'lookup', level: 'critical', code: 'storage.answer', operation: 4 })
  expect(d.notices.getState()[0]?.retry).toBe(first.retry)
  expect(d.notices.getState().map((n) => n.code)).toEqual(['storage.write', 'storage.answer', 'task.failed'])
})

test('剪贴板被禁用时记录操作失败，画面会提示，不在日志中写入原文', async () => {
  const { copyText } = await import('./platform/web/files.ts')
  const { diagnostics } = await import('./diagnostics.ts')
  diagnostics.open('test')
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(Error('secret')) } })
  try {
    expect(await copyText('private')).toBe(false)
    expect(diagnostics.notices.getState()).toHaveLength(0)
    expect(diagnostics.export()).toContain('clipboard.failed')
    expect(diagnostics.export()).not.toMatch(/secret|private/)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('同一异常在网络层与操作层只记一次，具体提示只给当前页面', () => {
  const { d } = make()
  const cause = new Error('private')
  d.report({ area: 'network', level: 'error', code: 'offline', visible: true }, cause)
  d.report({ area: 'account', level: 'error', code: 'account.failed', message: 'localized message' }, cause)
  expect(JSON.parse(d.export()).events).toHaveLength(1)
  expect(d.notices.getState()).toMatchObject([{ message: 'localized message' }])
  expect(d.export()).not.toMatch(/private|localized message/)
})

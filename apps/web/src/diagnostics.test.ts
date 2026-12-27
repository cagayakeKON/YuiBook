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
test('本机日志只包含白名单字段，按账号隔离，重新打开仍可查看', () => {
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
test('打开本机摘要才消除新错误提醒，重开仍保留历史，访客和账号互不影响', () => {
  const { d, storage, clock } = make()
  const error = { area: 'app', code: 'app.render', level: 'critical' } as const
  d.report({ ...error, level: 'warning' })
  expect(d.unreadErrors()).toBeNull()
  d.report(error)
  const file = d.export()
  const snapshot = d.summary()
  expect(d.unreadErrors()).toBe(1)
  const listener = vi.fn()
  const unsubscribe = d.subscribe(listener)
  snapshot.markSeen()
  expect(listener).toHaveBeenCalledOnce()
  expect(d.unreadErrors()).toBe(0)
  expect(d.export()).toBe(file)
  d.open('two', storage)
  d.report(error)
  snapshot.markSeen()
  expect(d.unreadErrors()).toBe(1)
  d.open('one', storage)
  expect(d.unreadErrors()).toBe(0)
  expect(d.export()).toBe(file)
  clock.now++
  d.report(error)
  expect(d.unreadErrors()).toBe(1)
  expect(d.summary().errors).toBe(2)
  unsubscribe()
})
test('只标记摘要展示过的错误，同一毫秒另一页新增的同类错误仍提醒，旧摘要不能让提醒重现', () => {
  const { d, storage, clock } = make()
  const other = createDiagnostics(() => clock.now)
  other.open('one', storage)
  const error = { area: 'app', code: 'app.error', level: 'error' } as const
  d.report(error)
  const first = d.summary()
  other.report(error)
  first.markSeen()
  expect(other.unreadErrors()).toBe(1)
  other.summary().markSeen()
  first.markSeen()
  expect(d.unreadErrors()).toBe(0)
  expect(d.summary().errors).toBe(2)
  clock.now += 7 * 86400000
  expect(d.unreadErrors()).toBeNull()
})
test('只保留最近一万条和七天以内的条目，拒绝损坏或夹带原文的记录', () => {
  const { d, clock, data, storage } = make()
  data.set('one', JSON.stringify([{ time: 0, code: 'task.pause', area: 'jobs', level: 'info', more: 'secret' }]))
  d.open('one', storage)
  expect(d.export()).not.toContain('secret')
  data.set('one', JSON.stringify(Array.from({ length: 10_005 }, (_, time) => ({ time, area: 'jobs', level: 'info', code: 'task.pause' }))))
  clock.now = 10_004
  d.open('one', storage)
  clock.now++
  d.report({ area: 'app', code: 'app.ready', level: 'info' })
  expect(JSON.parse(data.get('one') ?? '[]')).toHaveLength(10_000)
  expect(d.summary()).toMatchObject({ count: 10_000, first: 6, last: 10_005 })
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
  d.summary().markSeen()
  expect(d.unreadErrors()).toBe(0)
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

test('同账号的两个页面轮流记日志，查看和继续写入均保留另一页的操作', () => {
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

test('旧版日志里的严重错误计入日志摘要，不补造历史堆栈', () => {
  const { d, data, storage } = make()
  const old = Array.from({ length: 131 }, (_, i) => (i < 11 ? { time: 0, area: 'app', level: 'critical', code: 'app.render' } : { time: 0, area: 'app', level: 'info', code: 'app.ready' }))
  data.set('one', JSON.stringify(old))
  d.open('one', storage)
  const file = JSON.parse(d.export())
  expect(file.events).toEqual(old)
  expect(file.summary).toEqual({ count: 131, errors: 11, byLevel: { info: 120, warning: 0, error: 0, critical: 11 } })
  expect(d.summary()).toMatchObject(file.summary)
})

test('两种浏览器的错误栈脱敏后按顺序保留，跨层升级和重新打开日志不丢失', () => {
  const { d, data, storage } = make()
  const origin = 'https://local.example'
  vi.stubGlobal('location', { origin })
  try {
    const cause = new ReferenceError('private')
    cause.stack = [
      'ReferenceError: private',
      `    at private (${origin}/src/features/settings/SettingsDialog.tsx?t=secret:82:15)`,
      `    at ${origin}/assets/index-BJrs0sX0.js#secret:12:43`,
      `private@${origin}/node_modules/.vite/deps/react.js?v=secret:38:21`,
      `@${origin}/src/app/App.tsx:15:9`,
      '    at private (https://external.example/src/secret.ts:1:2)',
      '    at private (file:///C:/Users/private/src/test.ts:3:4)',
      `    at ${origin}/api/account/private.js:22:4`,
    ].join('\n')
    d.report({ area: 'app', code: 'app.error', level: 'error' }, cause)
    expect(d.notices.getState()[0]).not.toHaveProperty('stack')
    const related = {}
    d.relate(cause, related)
    d.report({ area: 'app', code: 'app.render', level: 'critical' }, related, `    at private (${origin}/src/app/App.tsx:81:2)`)
    d.open('one', storage)
    const file = JSON.parse(d.export())
    expect(file.summary.errors).toBe(1)
    expect(file.events).toEqual([
      {
        time: 0,
        level: 'critical',
        area: 'app',
        code: 'app.render',
        errorType: 'ReferenceError',
        stack: ['src/features/settings/SettingsDialog.tsx:82:15', 'assets/index-BJrs0sX0.js:12:43', 'deps/react.js:38:21', 'src/app/App.tsx:15:9'],
        componentStack: ['src/app/App.tsx:81:2'],
      },
    ])
    expect(data.get('one')).not.toMatch(/secret|private|example|Users/)
    expect(d.export()).not.toMatch(/secret|private|example|Users/)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('磁盘上的额外字段、伪造的路径和过长的堆栈都重新过滤', () => {
  const { d, data, storage } = make()
  const frame = 'src/app/App.tsx:15:2'
  const row = { time: 0, area: 'app', code: 'app.error', level: 'error', errorType: 'secret', stack: Array(60).fill(frame), componentStack: [null, {}, 'src/../secret.js:1:2', 'src/page.tsx?key=secret:1:2', 'secret'] }
  data.set('one', JSON.stringify([row, { ...row, level: 'info', code: 'app.ready' }]))
  d.open('one', storage)
  const file = JSON.parse(d.export())
  expect(file.events[0].stack).toEqual(Array(10).fill(frame))
  expect(file.events[0]).not.toHaveProperty('componentStack')
  expect(file.events[1]).not.toHaveProperty('stack')
  expect(data.get('one')).not.toContain('secret')
  expect(d.export()).not.toContain('secret')
})

test('异常没有可读的堆栈时仍记录错误码，不把原文当成调用栈', () => {
  const { d } = make()
  const notice = { area: 'app', code: 'app.rejection', level: 'critical' } as const
  const error = Object.defineProperty(new TypeError('private'), 'stack', {
    get() {
      throw Error('secret')
    },
  })
  d.report(notice, error)
  d.report(notice, 'secret')
  expect(JSON.parse(d.export()).events).toEqual([
    { ...notice, time: 0, errorType: 'TypeError' },
    { ...notice, time: 0 },
  ])
})

test('最低级别同时限制持久化、查看和复制，切回 INFO 恢复旧记录，不补记被过滤的事件', () => {
  const { d, data, storage, clock } = make()
  const other = createDiagnostics(() => clock.now)
  other.open('one', storage)
  const info = { area: 'app', level: 'info', code: 'app.ready' } as const
  d.report(info)
  d.setLevel('warning')
  other.report({ ...info, code: 'app.start' })
  other.report({ ...info, level: 'warning', code: 'app.capability' })
  expect(d.summary().lines.map((row) => row.level)).toEqual(['warning'])
  expect(data.get('one')).not.toContain('app.start')
  d.open('two', storage)
  expect(d.summary().level).toBe('info')
  d.open('one', storage)
  expect(d.summary().level).toBe('warning')
  d.setLevel('error')
  const before = data.get('one')
  const warning = { ...info, level: 'warning', code: 'clipboard.failed' } as const
  d.report(warning)
  d.report(info)
  expect(data.get('one')).toBe(before)
  expect(d.notices.getState()).toMatchObject([warning])
  expect(d.summary().count).toBe(0)
  d.report({ ...info, code: 'app.error', level: 'error' })
  d.report({ ...info, code: 'app.render', level: 'critical' })
  expect(other.summary().lines.map((row) => row.level)).toEqual(['error', 'critical'])
  expect(d.unreadErrors()).toBe(2)
  d.setLevel('info')
  expect(d.summary().byLevel).toEqual({ info: 1, warning: 1, error: 1, critical: 1 })
  data.set('one/level', 'invalid')
  expect(d.summary().level).toBe('info')
})

test('被过滤的警告升级后能写入错误，严重错误优先且仍可补存', () => {
  const { d } = make()
  d.setLevel('error')
  const cause = new TypeError('secret')
  const event = { area: 'jobs', code: 'jobs.failed', level: 'warning' } as const
  d.report(event, cause)
  expect(d.summary().count).toBe(0)
  d.report({ ...event, level: 'error' }, cause)
  expect(d.summary().lines).toMatchObject([{ level: 'error', details: '[jobs] jobs.failed TypeError' }])
  const retry = vi.fn()
  d.report({ ...event, level: 'critical', retry }, cause)
  expect(d.summary().lines).toMatchObject([{ level: 'critical' }])
  expect(d.notices.getState()).toMatchObject([{ level: 'critical', retry }])
})

test('警告保留安全的异常类型、原因码、操作编号和调用位置，重新读取也需脱敏', () => {
  const { d, data, storage } = make()
  const origin = 'https://local.example'
  vi.stubGlobal('location', { origin })
  try {
    d.setLevel('warning')
    const cause = new TypeError('timeout')
    cause.stack = 'TypeError: private\n    at secret (https://local.example/src/engine/send.ts?key=private:17:9)'
    d.report({ area: 'sync', code: 'sync.transfer', level: 'warning', message: 'private', operation: 5 }, cause)
    d.report({ area: 'app', code: 'clipboard.failed', level: 'warning' }, new TypeError('secret'))
    expect(data.get('one')).not.toMatch(/private|secret|https/)
    d.open('one', storage)
    expect(d.summary().lines).toMatchObject([{ details: '[sync] sync.transfer #5 TypeError timeout', trace: 'src/engine/send.ts:17:9' }, { details: '[app] clipboard.failed TypeError' }])
    d.report({ area: 'sync', code: 'sync.transfer', level: 'warning' }, 'http_403')
    d.report({ area: 'sync', code: 'sync.transfer', level: 'warning' }, 'http_403?token=secret')
    expect(
      d
        .summary()
        .lines.slice(-2)
        .map((line) => line.details),
    ).toEqual(['[sync] sync.transfer http_403', '[sync] sync.transfer'])
    data.set('one', data.get('one')?.replace('timeout', 'secret') ?? '')
    d.open('one', storage)
    expect(d.export()).not.toContain('secret')
  } finally {
    vi.unstubAllGlobals()
  }
})

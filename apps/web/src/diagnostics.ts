import { createStore } from 'zustand/vanilla'
import { captureTrace, cleanTrace, type Trace } from './diagnosticStack.ts'

const areas = ['app', 'account', 'sync', 'storage', 'import', 'jobs', 'speech', 'lookup', 'usage', 'align', 'explain', 'player', 'search', 'settings', 'network', 'worker', 'reader', 'shelf'] as const
export const logLevels = ['info', 'warning', 'error'] as const
export type LogLevel = (typeof logLevels)[number]
const levels = [...logLevels, 'critical'] as const
const actions = new Set([
  'book.add',
  'book.update',
  'book.cover',
  'book.remove',
  'book.restoreSamples',
  'book.reset',
  'book.audio',
  'book.restart',
  'book.finish',
  'bookmark.add',
  'bookmark.remove',
  'favorite.add',
  'favorite.remove',
  'favorite.save',
  'favorite.tag',
  'note.set',
  'note.choose',
  'tag.save',
  'tag.create',
  'sentence.edit',
  'sentence.merge',
  'sentence.delete',
  'book.rewrite',
  'timing.set',
  'settings.change',
  'lookup.clear',
  'action.undo',
])
/** 跨线程只接受这些固定码，写入和读回诊断记录时使用同一份名单。 */
export const workerCodes = ['format', 'broken', 'drm', 'locked', 'scan', 'pictures', 'tooBig', 'empty', 'import.dictionary', 'import.parse', 'speech.rate', 'align.sound', 'align.format', 'align.nothing', 'offline', 'space', 'worker.closed', 'worker.failed'] as const
const codes = new Set([
  ...actions,
  ...workerCodes,
  'unknown',
  'clipboard.failed',
  'app.start',
  'app.ready',
  'app.render',
  'app.error',
  'app.rejection',
  'app.reload',
  'app.download',
  'app.storage',
  'storage.queue',
  'ai.optional',
  'ai.response',
  'storage.usage.read',
  'storage.cache',
  'storage.undo',
  'reader.chapter',
  'reader.image',
  'words.load',
  'app.transition',
  'app.capability',
  'app.locale',
  'pwa.offline',
  'lookup.examples',
  'lookup.picture',
  'playback.redo',
  'explain.redo',
  'account.signout',
  'app.retry',
  'storage.read',
  'storage.pause',
  'storage.paid',
  'storage.answer',
  'storage.usage',
  'storage.write',
  'storage.retry',
  'storage.saved',
  'storage.space',
  'storage.cleanup',
  'task.add',
  'task.pause',
  'task.resume',
  'task.cancel',
  'task.done',
  'task.failed',
  'task.wait',
  'task.start',
  'jobs.failed',
  'jobs.uncertain',
  'sync.transfer',
  'sync.unmatched',
  'sync.undo',
  'sync.pending',
  'sync.failed',
  'sync.done',
  'sync.offline',
  'account.change',
  'account.signIn',
  'account.signOut',
  'account.failed',
  'search.failed',
  'reader.open',
  'playback.failed',
  'playback.slow',
  'lookup.failed',
  'import.failed',
  'import.start',
  'import.done',
  'keys.failed',
  'keys.remove',
  'timeout',
  'protocol',
  'proxy',
  'signedOut',
  'otherAccount',
  'full',
  'notFound',
  'badRequest',
  'restart',
  'notAdmin',
  'tooFast',
  'openrouter.key',
  'openrouter.busy',
  'openrouter.credit',
  'openrouter.refused',
  'deepgram.key',
  'deepgram.busy',
  'deepgram.credit',
  'deepgram.refused',
  'speech.bad',
  'speech.lost',
  'explain.bad',
  'explain.full',
  'content',
  'cloud.gone',
  'cloud.broken',
])
type Level = (typeof levels)[number]
type Area = (typeof areas)[number]
const explanationReasons = ['invalid-json', 'empty', 'missing', 'wrong-language', 'truncated', 'filtered', 'invalid-response'] as const
export type ExplanationIssue = (typeof explanationReasons)[number]
type ExplanationLog = { attempt: number; issue: ExplanationIssue; count: number; sentence?: string; line?: number }
type Entry = { time: number; area: Area; level: Level; code: string; operation?: number; ms?: number; reason?: string; explanation?: ExplanationLog } & Trace
export interface Notice {
  code: string
  area: Area
  level: Level
  /** 只用于当前提示条，禁止写进日志。 */
  message?: string
  visible?: boolean
  recovering?: boolean
  retry?: (() => Promise<void>) | undefined
  operation?: number
  /** 等了多少毫秒 */
  ms?: number
  explanation?: ExplanationLog
}
type Local = Pick<Storage, 'getItem' | 'setItem'>
type Viewed = { time: number; count: number }
const newer = (a: Viewed, b: Viewed) => a.time > b.time || (a.time === b.time && a.count > b.count)
export const LOG_LIMIT = 10_000
/** 一条事件对应一行。只拼接清洗过的字段，不读取提示内容、账号或原始异常。 */
function logLine(row: Entry, id: number) {
  const stamp = new Date(row.time)
  const local = new Date(row.time - stamp.getTimezoneOffset() * 60_000).toISOString().slice(0, 23).replace('T', ' ')
  const x = row.explanation
  const context = x && `attempt=${x.attempt} missing=${x.count} ${x.issue}${x.sentence ? ` line=${x.line} ${x.sentence}` : ''}`
  const details = [row.code, context, row.operation === undefined ? '' : `#${row.operation}`, row.ms === undefined ? '' : `${row.ms}ms`, row.errorType, row.reason].filter(Boolean).join(' ')
  const trace = [row.stack?.join(' ← '), row.componentStack?.join(' ← ')].filter(Boolean).join(' | ')
  return { id, trace, code: row.code, level: row.level, date: local.slice(0, 10), time: local.slice(11), details: `[${row.area}] ${details}` }
}
export type LogLine = ReturnType<typeof logLine>
const WEEK = 7 * 86400000
const isError = (entry: Entry) => entry.level === 'error' || entry.level === 'critical'
/** 提示信息和调用栈分开处理，界面传来的额外字段不写入日志。 */
function clean(row: Entry): Entry {
  const { time, level, area, operation, ms } = row
  const x = row.explanation
  let explanation: ExplanationLog | undefined
  if (area === 'explain' && row.code === 'explain.bad' && x && [1, 2, 3].includes(x.attempt) && explanationReasons.includes(x.issue) && Number.isSafeInteger(x.count)) {
    explanation = { attempt: x.attempt, count: x.count, issue: x.issue }
    if (x.attempt === 3 && x.count === 1 && typeof x.sentence === 'string' && typeof x.line === 'number' && Number.isSafeInteger(x.line)) {
      explanation.line = x.line
      explanation.sentence = x.sentence.replace(/\s+/gu, ' ').replace(/https?:\/\/\S+|sk-[\w-]+|Bearer +\S+/gi, '[redacted]')
    }
  }
  return { ...(explanation && { explanation }), time, level: levels.includes(level) ? level : 'error', area: areas.includes(area) ? area : 'app', code: codes.has(row.code) ? row.code : 'unknown', ...(Number.isSafeInteger(operation) ? { operation } : {}), ...(Number.isSafeInteger(ms) ? { ms } : {}) }
}
// 只接受程序预定义的原因码。任意错误消息可能带有密钥、网址或书籍原文。
const transferReasons = new Set(['checksum', 'conflict', 'empty', 'missingFile', 'network', 'other', 'sizeMismatch'])
function knownReason(code: string, value: unknown) {
  if (code === 'sync.transfer' && typeof value === 'string' && (transferReasons.has(value) || /^http_[45]\d{2}$/.test(value))) return { reason: value }
  return typeof value === 'string' && value !== code && codes.has(value) ? { reason: value } : {}
}
function captureReason(code: string, cause: unknown) {
  try {
    return knownReason(code, cause instanceof Error ? cause.message : cause)
  } catch {
    return {}
  }
}
function restore(row: Entry): Entry {
  const entry = clean(row)
  return entry.level === 'info' ? entry : { ...entry, ...knownReason(entry.code, row.reason), ...cleanTrace(row) }
}
export function createDiagnostics(now = Date.now) {
  let events: Entry[] = []
  // 只格式化新增行，同一毫秒的相同事件也要有独立且稳定的渲染标识。
  let nextId = 0
  const lines = new WeakMap<Entry, LogLine>()
  const lineFor = (entry: Entry) => {
    let line = lines.get(entry)
    if (!line) {
      line = logLine(entry, ++nextId)
      lines.set(entry, line)
    }
    return line
  }
  // 多层处理同一个错误时，底层记录原因，界面仍可补上提示。
  let seen = new WeakMap<object, { entry: Entry; notice?: Notice }>()
  let local: Local | undefined
  let name = ''
  let last: string | null = null
  let level: LogLevel = 'info'
  const includes = (row: Entry) => levels.indexOf(row.level) >= levels.indexOf(level)
  const refreshLevel = () => {
    if (!local) return
    try {
      const saved = local.getItem(name + '/level')
      level = logLevels.find((item) => item === saved) ?? 'info'
    } catch {
      // 读取受限时沿用本页的选择。
    }
  }
  let viewed: Viewed = { time: -1, count: 0 }
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  // 只保存已显示的最后一个错误的时间和同毫秒内的错误数，独立于日志正文。
  const refreshViewed = () => {
    try {
      const saved = JSON.parse(local?.getItem(name + '/viewed') ?? 'null')
      if (Number.isSafeInteger(saved?.time) && Number.isSafeInteger(saved?.count) && saved.count > 0 && saved.count <= LOG_LIMIT && newer(saved, viewed)) viewed = saved
    } catch {
      // 标记损坏或无法读取时沿用本页进度，不影响日志。
    }
  }
  const markSeen = (key: string, snapshot: Viewed) => {
    if (key !== name) return
    refreshViewed()
    if (!newer(snapshot, viewed)) return
    viewed = snapshot
    try {
      local?.setItem(name + '/viewed', JSON.stringify(viewed))
    } catch {
      // 无法写入时仍在本页消除提醒。
    }
    notify()
  }
  const refresh = () => {
    if (!local) return
    try {
      const raw = local.getItem(name)
      if (raw === last) return
      last = raw
      const rows: unknown = JSON.parse(raw ?? '[]')
      if (Array.isArray(rows)) events = rows.filter((r) => r && Number.isSafeInteger(r.time)).map(restore)
    } catch {
      // 无法读取已有记录时仍可查看本页日志。
    }
  }
  const notices = createStore<Notice[]>(() => [])
  const trim = () => {
    const at = now()
    events = events.filter((e) => e.time > at - WEEK && e.time <= at).slice(-LOG_LIMIT)
  }
  const persist = () => {
    trim()
    try {
      if (local) {
        last = JSON.stringify(events)
        local.setItem(name, last)
      }
    } catch {
      local = undefined
    }
  }
  const open = (key: string, target?: Local) => {
    name = key
    events = []
    viewed = { time: -1, count: 0 }
    notices.setState([], true)
    seen = new WeakMap()
    local = target
    last = null
    level = 'info'
    refreshLevel()
    refresh()
    refreshViewed()
    persist()
    notify()
  }
  const report = (event: Notice, cause?: unknown, componentStack?: string | null) => {
    const entry = clean({ ...event, time: now() })
    const key = cause !== null && typeof cause === 'object' ? cause : undefined
    const previous = key && seen.get(key)
    const upgrade = previous && levels.indexOf(entry.level) > levels.indexOf(previous.entry.level)
    const current: { entry: Entry; notice?: Notice } = previous ?? { entry }
    if (!previous || upgrade) {
      refreshLevel()
      // 级别只限制写入，不能吞掉页面提示、补存或后来升级的严重错误。
      if (includes(entry)) {
        refresh()
        const index = previous ? events.indexOf(previous.entry) : -1
        const recorded = entry.level === 'info' ? entry : { ...entry, ...(previous && cleanTrace(previous.entry)), ...captureReason(entry.code, cause), ...captureTrace(cause, componentStack) }
        if (index >= 0) events[index] = recorded
        else events.push(recorded)
        current.entry = recorded
        persist()
        notify()
      } else current.entry = entry
      if (key) seen.set(key, current)
    }
    if (entry.level === 'info' || event.visible || (event.recovering && entry.level !== 'critical')) return
    // 已消费的普通提示不因较晚结束的上层请求重现。再次主动补存仍能取回严重提示。
    const retrying = event.retry && current.notice === event
    if (current.notice && !upgrade && entry.level !== 'critical' && !retrying) return
    let pending = notices.getState()
    if (current.notice && pending.includes(current.notice)) {
      if (!upgrade) return
      pending = pending.filter((n) => n !== current.notice)
    }
    const duplicate = pending.find((n) => n.area === entry.area && n.code === entry.code && n.level === entry.level && n.operation === entry.operation && n.message === event.message)
    if (duplicate) {
      current.notice = duplicate
      return
    }
    const next = { ...entry, retry: event.retry, ...(event.message && { message: event.message }) }
    current.notice = next
    const before = entry.level === 'critical' ? pending.findIndex((n) => n.level !== 'critical') : -1
    notices.setState(before < 0 ? [...pending, next] : [...pending.slice(0, before), next, ...pending.slice(before)], true)
  }
  const counts = (rows = events) => {
    const byLevel = { info: 0, warning: 0, error: 0, critical: 0 }
    for (const event of rows) byLevel[event.level]++
    return { count: rows.length, errors: byLevel.error + byLevel.critical, byLevel }
  }
  return {
    open,
    report,
    notices,
    setLevel(value: LogLevel) {
      level = value
      try {
        local?.setItem(name + '/level', value)
      } catch {
        local = undefined
      }
      notify()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      const onStorage = (event: StorageEvent) => {
        if (event.key === name || event.key === name + '/viewed' || event.key === name + '/level') listener()
      }
      if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
      return () => {
        listeners.delete(listener)
        if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
      }
    },
    /** null 表示没有错误记录，0 表示有历史记录且都已查看。 */
    unreadErrors() {
      refresh()
      trim()
      refreshViewed()
      const errors = events.filter(isError)
      if (!errors.length) return null
      const later = errors.filter((e) => e.time > viewed.time).length
      const same = errors.filter((e) => e.time === viewed.time).length
      return later + Math.max(0, same - viewed.count)
    },
    /** 将本页已经记录过的原因关联到一次状态更新，原始异常不会进入状态、数据库或跨页消息。 */
    relate(cause: unknown, state: object) {
      if (!cause || typeof cause !== 'object') return
      const recorded = seen.get(cause)
      if (recorded) seen.set(state, recorded)
    },
    dismiss: (notice = notices.getState()[0]) =>
      notices.setState(
        notices.getState().filter((n) => n !== notice),
        true,
      ),
    summary() {
      refresh()
      trim()
      refreshLevel()
      const sorted = events.filter(includes).sort((a, b) => a.time - b.time)
      const lastError = sorted.findLast(isError)
      const key = name
      const snapshot = lastError && { time: lastError.time, count: sorted.filter((e) => e.time === lastError.time && isError(e)).length }
      return {
        ...counts(sorted),
        level,
        lines: sorted.map(lineFor),
        first: sorted[0]?.time,
        last: sorted.at(-1)?.time,
        lastError: lastError && clean(lastError),
        temporary: !local,
        markSeen() {
          if (snapshot) markSeen(key, snapshot)
        },
      }
    },
    export() {
      refresh()
      trim()
      return JSON.stringify({ version: 1, summary: counts(), events }, null, 2)
    },
  }
}
export const diagnostics = createDiagnostics()
export const report = diagnostics.report
/** 只接受命令名，不读取参数。阅读进度与分词点击不写日志。 */
export function recordAction(name: string) {
  if (name === 'book.open') return report({ area: 'reader', code: 'reader.open', level: 'info' })
  if (actions.has(name)) report({ area: name === 'settings.change' ? 'settings' : 'storage', code: name, level: 'info' })
}
export function openDiagnostics(key: string) {
  try {
    diagnostics.open(key, localStorage)
  } catch {
    diagnostics.open('')
  }
}

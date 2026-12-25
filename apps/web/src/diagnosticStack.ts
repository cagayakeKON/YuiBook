/** 只留应用脚本的相对位置。错误首行、函数名、完整网址和本机路径都可能夹带用户数据。 */
export interface Trace {
  errorType?: string
  stack?: string[]
  componentStack?: string[]
}

const types = new Set([
  'Error',
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'URIError',
  'EvalError',
  'AggregateError',
  'AbortError',
  'DataCloneError',
  'DataError',
  'InvalidStateError',
  'NetworkError',
  'NotAllowedError',
  'NotFoundError',
  'NotSupportedError',
  'QuotaExceededError',
  'SecurityError',
  'TimeoutError',
  'TransactionInactiveError',
  'UnknownError',
])
const MAX_FRAMES = 10
const position = /^(?:src\/(?:[\w-]+\/)*[\w.-]+\.[jt]sx?|assets\/[\w.-]+-[\w-]{8}\.js|deps\/[\w.-]+\.js):\d{1,8}:\d{1,8}$/
const valid = (value: unknown): value is string => typeof value === 'string' && value.length <= 128 && position.test(value)

function frames(raw: unknown): string[] {
  const origin = globalThis.location?.origin
  if (!origin || origin === 'null' || typeof raw !== 'string') return []
  const result: string[] = []
  // Chromium 用 at fn (url:行:列)，WebKit 用 fn@url:行:列，也有匿名调用。
  for (const line of raw.slice(0, 16384).split('\n', 64)) {
    const match = /^(?:at (?:.* \()?|[^@]*@)?(\S+):(\d+):(\d+)\)?$/.exec(line.trim())
    const url = match?.[1]
    if (!match || !url?.startsWith(`${origin}/`)) continue
    const file = url
      .slice(origin.length + 1)
      .split(/[?#]/, 1)[0]
      ?.replace(/^node_modules\/\.vite(?:-browser)?\/deps\//, 'deps/')
    const frame = `${file}:${match[2]}:${match[3]}`
    if (valid(frame)) result.push(frame)
    if (result.length === MAX_FRAMES) break
  }
  return result
}

/** 从磁盘读回时再检查一次，不能直接信任已有的日志。 */
export function cleanTrace(row: Trace): Trace {
  const trace: Trace = {}
  if (row.errorType && types.has(row.errorType)) trace.errorType = row.errorType
  for (const field of ['stack', 'componentStack'] as const) {
    const value = row[field]
    if (!Array.isArray(value)) continue
    const safe = value.slice(0, MAX_FRAMES).filter(valid)
    if (safe.length) trace[field] = safe
  }
  return trace
}

export function captureTrace(cause: unknown, componentStack?: string | null): Trace {
  const trace: Trace = { componentStack: frames(componentStack) }
  try {
    if (cause instanceof Error || cause instanceof DOMException) {
      trace.errorType = cause.name
      trace.stack = frames(cause.stack)
    }
  } catch {
    // 异常对象的属性也可能抛错，不能因此丢掉原来的错误码。
  }
  return cleanTrace(trace)
}

import { fallback } from '../errors.ts'

/** 对方太忙时，每次多等一会儿再发 */
const WAITS = [2_000, 6_000, 15_000, 40_000]
/** 锁屏、合上电脑以后回来，时间一下子过去了这么久：路上的请求多半已经死了，重发 */
const FROZEN = 100_000
const SHARED_STATUS: Record<number, 'key' | 'credit'> = { 401: 'key', 402: 'credit', 403: 'key' }

export type RequestProgress = (state: 'request' | 'sending' | 'waiting' | 'retry', retryAt?: number) => void

/** 同一任务可以有多次请求并发退避，只显示下一次确切的重试时间。 */
export function retrySchedule(changed: (next?: number) => void) {
  const pending = new Map<symbol, number>()
  return (time: number) => {
    const key = Symbol()
    pending.set(key, time)
    changed(Math.min(...pending.values()))
    return () => {
      pending.delete(key)
      changed(pending.size ? Math.min(...pending.values()) : undefined)
    }
  }
}
export type OnRetry = ReturnType<typeof retrySchedule>

export interface Sending {
  onRetry?: OnRetry
  progress?: RequestProgress
  service: 'openrouter' | 'deepgram'
  /** 发的时候才取，不存 */
  secret(): Promise<string | null>
  /** 密钥放在哪个头里 */
  authorize(secret: string): string
  /** 最多等多久 */
  timeout: number
  /** 对方忙的时候，每次等多久再发。人正等着听的，不能等太久 */
  waits?: readonly number[]
  /** 已经发出的请求正常接收，暂停或取消后不再发下一次。 */
  running?(): boolean
}
/** 出错的代码。不是我们认识的样子就是 unknown，免得把对方说的话写到画面上 */
export const codeOf = (error: unknown): string => (error instanceof Error && /^[a-z]+(\.[a-z]+)?$/i.test(error.message) ? error.message : 'unknown')
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
type Wait = (ms: number) => Promise<unknown>

/** 已经付费的响应不可读时停止，不让任务队列按服务忙重发。 */
export async function paidJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    throw new Error('ai.response')
  }
}
/** 模型目录、密钥验证和对账可以降级。只记响应无法解析，不记响应内容。 */
const unreadable = { area: 'network', level: 'warning', code: 'ai.response' } as const
export const responseJson = (response: Response): Promise<unknown> => fallback(() => paidJson(response), null, unreadable)
const reasonOf = (response: Response) => fallback(() => response.text(), '', unreadable)

/** 对方不接受。code 是最后那一段代码 */
class Refused extends Error {}
/** 对方忙。过这么多毫秒再说 */
class Busy extends Error {
  readonly after: number
  constructor(after: number) {
    super('busy')
    this.after = after
  }
}
/** 不是密钥、不是请求写错了，是内容让它不肯回答。没有专门的代码，只能看它说了什么 */
const ABOUT_CONTENT = /prohibited|safety|blocked|content.?filter|flagged|moderation/i
/** 回答说不行：分清是哪一种 */
async function check(r: Response, service: Sending['service']): Promise<Response> {
  if (r.ok) return r
  const retryAfter = () => Math.min(60, Number(r.headers.get('retry-after')) || 0) * 1000
  if (service === 'openrouter' && r.status === 402) {
    const reason = await reasonOf(r)
    if (/\bopenrouter_in_flight_budget\b/.test(reason)) throw new Busy(retryAfter())
  }
  if ((r.status === 400 || r.status === 403) && ABOUT_CONTENT.test(await reasonOf(r))) throw new Refused('content')
  const shared = SHARED_STATUS[r.status]
  if (shared) throw new Refused(`${service}.${shared}`)
  if (r.status !== 408 && r.status !== 429 && r.status < 500) throw new Refused(`${service}.refused`)
  throw new Busy(retryAfter())
}

let updating = false
let activeRequests = 0
export const holdRequests = (hold: boolean) => {
  updating = hold
}
export const requestsActive = () => activeRequests > 0
/** 做一次，忙的时候等一会儿再做；别的问题变成代码 */
async function insist<T>(go: (headers: Record<string, string>) => Promise<T>, { service, secret, authorize, waits = WAITS, running, progress, onRetry }: Sending, wait: Wait): Promise<T> {
  for (let tries = 0; ; tries++) {
    const key = await secret()
    if (updating || (running && !running())) throw new Error('stopped')
    if (!key) throw new Error(`${service}.key`)
    let after = 0
    try {
      activeRequests++
      try {
        return await go({ Authorization: authorize(key) })
      } finally {
        activeRequests--
      }
    } catch (error) {
      if (error instanceof Refused) throw new Error(error.message)
      if (error instanceof Busy) after = error.after
      else {
        const name = error instanceof Error ? error.name : ''
        // 不是等太久、也不是冻住了，就是连不上
        if (name !== 'TimeoutError' && name !== 'AbortError' && (globalThis.navigator?.onLine === false || tries >= 1)) throw new Error('offline')
      }
    }
    const pause = waits[tries]
    if (pause === undefined) throw new Error(`${service}.busy`)
    const delay = Math.max(pause, after)
    const retryAt = Date.now() + delay
    progress?.('retry', retryAt)
    const resume = onRetry?.(retryAt)
    try {
      await wait(delay)
    } finally {
      resume?.()
    }
  }
}
/** 最多等这么久。锁屏回来的，马上算断了 */
async function within<T>(timeout: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController()
  let last = Date.now()
  const watch = setInterval(() => {
    const now = Date.now()
    if (now - last > FROZEN) stop.abort()
    last = now
  }, 1000)
  try {
    return await work(AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]))
  } finally {
    clearInterval(watch)
  }
}
const quiet = (init: RequestInit, headers: Record<string, string>, signal: AbortSignal): RequestInit => ({ ...init, headers: { ...init.headers, ...headers }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal })

/** fetch 没有请求体写完的事件。仅上传识别片段时用 XHR，和其他请求共用超时、鉴权和重试。 */
function upload(url: string, body: Blob, headers: Headers, signal: AbortSignal, progress: RequestProgress): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.responseType = 'arraybuffer'
    for (const [key, value] of headers) xhr.setRequestHeader(key, value)
    const abort = () => xhr.abort()
    signal.throwIfAborted()
    signal.addEventListener('abort', abort, { once: true })
    xhr.onloadend = () => signal.removeEventListener('abort', abort)
    xhr.onerror = () => reject(new Error('offline'))
    xhr.onabort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    // 某些浏览器或拦截代理不会提供上传事件。只能确认已发起请求时，不猜测仍在上传。
    let state = 'request'
    const report = (next: 'sending' | 'waiting') => {
      if (next === state) return
      state = next
      progress(next)
    }
    xhr.upload.onprogress = (e) => report(e.lengthComputable && e.loaded === e.total ? 'waiting' : 'sending')
    xhr.upload.onload = () => report('waiting')
    xhr.onload = () => {
      const retry = xhr.getResponseHeader('Retry-After')
      resolve(new Response(xhr.status === 204 || xhr.status === 205 || xhr.status === 304 ? null : xhr.response, { status: xhr.status, headers: retry ? { 'Retry-After': retry } : {} }))
    }
    progress('request')
    xhr.send(body)
  })
}

/**
 * 发一个要花钱的请求。忙的时候等一会儿再发；别的问题变成代码：
 * offline 没有网，xxx.key 密钥不能用，xxx.credit 没有额度，xxx.busy 一直很忙，xxx.refused 对方不接受这个请求，content 对方不肯回答这些内容。
 */
export const send = (url: string, init: RequestInit, how: Sending, wait: Wait = sleep): Promise<Response> =>
  insist(
    (headers) =>
      within(how.timeout, async (signal) => {
        const request = quiet(init, headers, signal)
        if (how.progress && init.body instanceof Blob && typeof XMLHttpRequest !== 'undefined') return check(await upload(url, init.body, new Headers(request.headers), signal, how.progress), how.service)
        const r = await fetch(url, request)
        // 内容也收完才算，不然锁屏时会停在一半
        return check(new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers }), how.service)
      }),
    how,
    wait,
  )

/**
 * 边传边收的请求，每收到一条就叫一次 onData。
 * onData 返回 true 是已经收到了内容：以后再断，不重发，返回 false，收到多少算多少。收完整了返回 true。
 * 对方在中途说不行的，由 onData 抛出 again() 或 no()。
 */
export const stream = (url: string, init: RequestInit, how: Sending, onData: (data: string) => boolean, wait: Wait = sleep): Promise<boolean> =>
  insist(
    async (headers) => {
      let begun = false
      let receiving = false
      try {
        await within(how.timeout, async (signal) => {
          const r = await check(await fetch(url, quiet(init, headers, signal)), how.service)
          const reader = r.body?.pipeThrough(new TextDecoderStream()).getReader()
          let rest = ''
          for (;;) {
            const { value, done } = (await reader?.read()) ?? { value: undefined, done: true }
            rest += value ?? ''
            const lines = rest.split(/\r?\n/)
            rest = done ? '' : (lines.pop() ?? '')
            // 冒号开头的是“还在做”，只是为了不断开
            for (const line of lines) {
              if (!line.startsWith('data:')) continue
              receiving = true
              begun = onData(line.slice(5).trim()) || begun
              receiving = false
            }
            if (done) return
          }
        })
        return true
      } catch (error) {
        // 本地消费回调已经拿到响应。意外异常不能当断网重发；服务明确要求的重试仍按原规则。
        if (receiving && !(error instanceof Busy || error instanceof Refused)) throw no('ai.response')
        if (!begun) throw error
        return false
      }
    },
    how,
    wait,
  )
/** 中途说忙，和中途说不行 */
export const again = (): Error => new Busy(0)
export const no = (code: string): Error => new Refused(code)

/** 对方太忙时，每次多等一会儿再发 */
const WAITS = [2_000, 6_000, 15_000, 40_000]
/** 锁屏、合上电脑以后回来，时间一下子过去了这么久：路上的请求多半已经死了，重发 */
const FROZEN = 100_000
const SHARED_STATUS: Record<number, 'key' | 'credit'> = { 401: 'key', 402: 'credit', 403: 'key' }

export interface Sending {
  service: 'openrouter' | 'deepgram'
  /** 发的时候才取，不存 */
  secret(): Promise<string | null>
  /** 密钥放在哪个头里 */
  authorize(secret: string): string
  /** 最多等多久 */
  timeout: number
  /** 对方忙的时候，每次等多久再发。人正等着听的，不能等太久 */
  waits?: readonly number[]
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * 发一个要花钱的请求。忙的时候等一会儿再发；别的问题变成代码：
 * offline 没有网，xxx.key 密钥不能用，xxx.credit 没有额度，xxx.busy 一直很忙，xxx.refused 对方不接受这个请求。
 */
export async function send(url: string, init: RequestInit, { service, secret, authorize, timeout, waits = WAITS }: Sending, wait: (ms: number) => Promise<unknown> = sleep): Promise<Response> {
  for (let tries = 0; ; tries++) {
    const key = await secret()
    if (!key) throw new Error(`${service}.key`)
    let after = 0
    try {
      const r = await once(url, { ...init, headers: { ...init.headers, Authorization: authorize(key) }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' }, timeout)
      if (r.ok) return r
      const shared = SHARED_STATUS[r.status]
      if (shared) throw new Refused(`${service}.${shared}`)
      if (r.status !== 408 && r.status !== 429 && r.status < 500) throw new Refused(`${service}.refused`)
      after = Math.min(60, Number(r.headers.get('retry-after')) || 0) * 1000
    } catch (error) {
      if (error instanceof Refused) throw new Error(error.message)
      const name = error instanceof Error ? error.name : ''
      // 不是等太久、也不是冻住了，就是连不上
      if (name !== 'TimeoutError' && name !== 'AbortError' && (globalThis.navigator?.onLine === false || tries >= 1)) throw new Error('offline')
    }
    const pause = waits[tries]
    if (pause === undefined) throw new Error(`${service}.busy`)
    await wait(Math.max(pause, after))
  }
}
class Refused extends Error {}

async function once(url: string, init: RequestInit, timeout: number): Promise<Response> {
  const stop = new AbortController()
  let last = Date.now()
  const watch = setInterval(() => {
    const now = Date.now()
    if (now - last > FROZEN) stop.abort()
    last = now
  }, 1000)
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]) })
    // 内容也收完才算，不然锁屏时会停在一半
    return new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers })
  } finally {
    clearInterval(watch)
  }
}

import { afterEach, describe, expect, test, vi } from 'vitest'
import { again, no, type Sending, send, stream } from './send.ts'

afterEach(() => vi.unstubAllGlobals())
const how: Sending = { service: 'deepgram', secret: async () => 'made-up', authorize: (key) => `Token ${key}`, timeout: 1000 }
const waits: number[] = []
const wait = async (ms: number) => void waits.push(ms)
test('引擎异常 流式消费回调出错时不能将已收到的结果按断网重发', async () => {
  const request = vi.fn(async () => new Response('data: received\n'))
  vi.stubGlobal('fetch', request)
  await expect(
    stream(
      'https://x.test',
      {},
      how,
      () => {
        throw new Error('private-detail')
      },
      wait,
    ),
  ).rejects.toThrow('ai.response')
  expect(request).toHaveBeenCalledOnce()
})
/** 对方依次这样回答。数字是状态，null 是连不上 */
function answers(...list: (number | null)[]) {
  waits.length = 0
  const got: [string, RequestInit][] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    got.push([url, init])
    const status = list.length > 1 ? list.shift() : list[0]
    if (status === null || status === undefined) throw new TypeError('Failed to fetch')
    return new Response('{}', { status, headers: status === 429 ? { 'retry-after': '9' } : {} })
  })
  return got
}

test('密钥只放在头里，不带来源和 cookie', async () => {
  const got = answers(200)
  await send('https://x.test/a', { method: 'POST' }, how, wait)
  expect(got[0]?.[0]).not.toContain('made-up')
  expect(got[0]?.[1]).toMatchObject({ headers: { Authorization: 'Token made-up' }, credentials: 'omit', referrerPolicy: 'no-referrer' })
})
test('忙的时候等一会儿再发，对方说了要等多久就听它的', async () => {
  const got = answers(429, 503, 200)
  expect((await send('https://x.test', {}, how, wait)).status).toBe(200)
  expect(got).toHaveLength(3)
  expect(waits).toEqual([9000, 6000])
})
test('等着重试时任务暂停，不再发新的请求', async () => {
  const got = answers(429, 200)
  let running = true
  const stop = async () => {
    running = false
  }
  await expect(send('https://x.test', {}, { ...how, running: () => running }, stop)).rejects.toThrow('stopped')
  expect(got).toHaveLength(1)
})
test.each(['send', 'stream'])('OpenRouter 的 %s 遇到并发预算不足时按提示等待，余额不足才停止', async (mode) => {
  const options: Sending = { ...how, service: 'openrouter' }
  const request = () => (mode === 'send' ? send('https://x.test', {}, options, wait) : stream('https://x.test', {}, options, () => true, wait))
  waits.length = 0
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 402, metadata: { reason: 'openrouter_in_flight_budget' } } }), { status: 402, headers: { 'retry-after': '3' } }))
    .mockResolvedValueOnce(new Response('data: {}\n'))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 402, message: 'Insufficient credits' } }), { status: 402 }))
  vi.stubGlobal('fetch', fetch)

  await request()
  await expect(request()).rejects.toThrow('openrouter.credit')
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(waits).toEqual([3000])
})
test.each([
  [401, 'deepgram.key'],
  [403, 'deepgram.key'],
  [402, 'deepgram.credit'],
  [400, 'deepgram.refused'],
  [500, 'deepgram.busy'],
  [null, 'offline'],
])('回答 %s 就是 %s', async (status, code) => {
  answers(status)
  await expect(send('https://x.test', {}, how, wait)).rejects.toThrow(code)
})
test('没有密钥就不发', async () => {
  const got = answers(200)
  await expect(send('https://x.test', {}, { ...how, secret: async () => null }, wait)).rejects.toThrow('deepgram.key')
  expect(got).toHaveLength(0)
})
test('对方因为内容不肯回答，和请求写错了分开', async () => {
  vi.stubGlobal('fetch', async () => new Response('{"error":{"message":"PROHIBITED_CONTENT"}}', { status: 400 }))
  await expect(send('https://x.test', {}, how, wait)).rejects.toThrow('content')
  vi.stubGlobal('fetch', async () => new Response('{"error":{"message":"No endpoints found matching your data policy"}}', { status: 404 }))
  await expect(send('https://x.test', {}, how, wait)).rejects.toThrow('deepgram.refused')
})

describe('边传边收', () => {
  /** 对方分几次传来，最后可以突然断开 */
  const pieces = (list: string[], cut = false) => {
    let sent = 0
    vi.stubGlobal('fetch', async () => {
      sent++
      const bytes = new TextEncoder().encode(list.join(''))
      let at = 0
      return new Response(
        new ReadableStream({
          pull(c) {
            // 每次只给 7 个字节，汉字和行都会被切断
            if (at < bytes.length) {
              c.enqueue(bytes.slice(at, at + 7))
              at += 7
            } else if (cut) c.error(new TypeError('network'))
            else c.close()
          },
        }),
      )
    })
    return () => sent
  }
  test('汉字被切成两半也接得上，“还在做”的那几行不算', async () => {
    pieces([': 还在做\n\n', 'data: 一只猫\r\n\r\n', 'data: 两只猫\n\n', 'data: [DONE]'])
    const got: string[] = []
    expect(await stream('https://x.test', {}, how, (d) => got.push(d) > 0, wait)).toBe(true)
    expect(got).toEqual(['一只猫', '两只猫', '[DONE]'])
  })
  test('收到内容以后断开：不重发，说没有收完', async () => {
    const sent = pieces(['data: 一\n'], true)
    expect(await stream('https://x.test', {}, how, () => true, wait)).toBe(false)
    expect(sent()).toBe(1)
  })
  test('还没有收到内容就断开：再发一次，还不行就是没有网', async () => {
    const sent = pieces([': 还在做\n'], true)
    await expect(stream('https://x.test', {}, how, () => false, wait)).rejects.toThrow('offline')
    expect(sent()).toBe(2)
  })
  test('中途说忙就再发，说不行就停', async () => {
    const sent = pieces(['data: x\n'])
    await expect(
      stream(
        'https://x.test',
        {},
        { ...how, waits: [1] },
        () => {
          throw again()
        },
        wait,
      ),
    ).rejects.toThrow('deepgram.busy')
    expect(sent()).toBe(2)
    await expect(
      stream(
        'https://x.test',
        {},
        how,
        () => {
          throw no('content')
        },
        wait,
      ),
    ).rejects.toThrow('content')
    expect(sent()).toBe(3)
  })
})

test('识别上传有独立的请求、发送、等待和限流重试阶段', async () => {
  const steps: string[] = []
  let requests = 0
  class Upload {
    upload = { onprogress: (_: unknown) => {}, onload: () => {} }
    status = 200
    response = new TextEncoder().encode('{}')
    open() {}
    setRequestHeader() {}
    getResponseHeader() {
      return null
    }
    onload() {}
    onloadend() {}
    send() {
      this.upload.onprogress({ lengthComputable: true, loaded: 1, total: 3 })
      this.upload.onload()
      this.status = ++requests === 1 ? 429 : 200
      this.onload()
      this.onloadend()
    }
  }
  vi.stubGlobal('XMLHttpRequest', Upload)
  const response = await send(
    'https://test.invalid',
    { method: 'POST', body: new Blob(['abc']) },
    {
      ...how,
      progress(state, at) {
        if (state === 'retry') expect(at).toBeGreaterThan(Date.now())
        steps.push(state)
      },
    },
    async () => {},
  )
  expect(response.ok).toBe(true)
  expect(steps).toEqual(['request', 'sending', 'waiting', 'retry', 'request', 'sending', 'waiting'])
})
